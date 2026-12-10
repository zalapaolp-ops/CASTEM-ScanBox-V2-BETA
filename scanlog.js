// scanlog.js — ตัวกลางคุยกับ Apps Script (บันทึกสแกน / ดูความคืบหน้า) ใช้ร่วมกันทั้ง index.html และ progress.html
(function (global) {
  "use strict";

  // ใช้ URL เดียวกับ SCRIPT_URL ใน index.html
  const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbw3UvwvBumX3Gx4Sp3FaD5fJnB2_b_0cBGdlGr8UxnxfHuRdX5pp2bH-CrxeTJ7VBV4/exec";
  const PENDING_KEY = "scanlog_pending";
  const DEVICE_KEY = "scanlog_device";

  function lsGet(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function getDevice() {
    let d = lsGet(DEVICE_KEY, null);
    if (!d) { d = "เครื่อง-" + Math.floor(100 + Math.random() * 900); lsSet(DEVICE_KEY, d); }
    return d;
  }
  function setDevice(name) {
    name = String(name || "").trim().slice(0, 20);
    if (name) lsSet(DEVICE_KEY, name);
    return getDevice();
  }

  // ใช้ fetch แบบไม่แนบคุกกี้ (credentials: "omit")
  // มือถือที่ล็อกอิน Google หลายบัญชี ถ้าแนบคุกกี้ไปจะโดนหน้า "ไม่สามารถเปิดไฟล์ได้"
  async function request(params, timeoutMs) {
    const q = Object.keys(params).map(k => encodeURIComponent(k) + "=" + encodeURIComponent(params[k])).join("&");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 20000);
    try {
      const res = await fetch(SCRIPT_URL + "?" + q, { credentials: "omit", cache: "no-store", signal: ctrl.signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (e) {
      throw new Error(e.name === "AbortError" ? "timeout" : e.message);
    } finally {
      clearTimeout(timer);
    }
  }

  // คำตอบจากระบบสแกนกลางต้องมี ok:true เสมอ ถ้าไม่มีแปลว่า /exec ยังเป็นโค้ดเก่า
  async function call(params) {
    const r = await request(params);
    if (r && r.ok === true) return r;
    if (r && r.ok === false) throw new Error(r.error || "Apps Script error");
    throw new Error("Apps Script ที่ URL นี้ยังเป็นเวอร์ชันเก่า");
  }

  // ---- คิวสแกนที่ส่งไม่สำเร็จ (เน็ตหลุดในโกดัง) จะส่งซ้ำให้เองเมื่อกลับมาออนไลน์ ----
  let flushing = false;
  async function flushPending() {
    if (flushing) return;
    flushing = true;
    try {
      let q = lsGet(PENDING_KEY, []);
      while (q.length) {
        const item = q[0];
        try {
          await call({ action: "scan", boxNo: item.boxNo, device: item.device, t: item.t });
        } catch (e) { break; }
        q.shift();
        lsSet(PENDING_KEY, q);
      }
    } finally { flushing = false; }
  }

  // คืนค่า {status:'new'|'duplicate'|'notfound'|'queued', by, at, basket:{no,total,scanned}}
  async function record(boxNo) {
    const item = { boxNo: boxNo, device: getDevice(), t: Date.now() };
    try {
      const r = await call({ action: "scan", boxNo: item.boxNo, device: item.device, t: item.t });
      flushPending();
      return r;
    } catch (e) {
      const q = lsGet(PENDING_KEY, []);
      if (!q.some(x => x.boxNo === item.boxNo)) { q.push(item); lsSet(PENDING_KEY, q); }
      return { status: "queued", error: e.message };
    }
  }

  function undo(boxNo) { return call({ action: "undo", boxNo: boxNo }); }
  function progress(ver) { return call({ action: "progress", ver: ver || "" }); }
  function pendingCount() { return lsGet(PENDING_KEY, []).length; }

  global.addEventListener("online", flushPending);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") flushPending(); });
  flushPending();

  global.ScanLog = { record, undo, progress, getDevice, setDevice, pendingCount, flushPending };
})(window);
