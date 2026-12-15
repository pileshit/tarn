(function () {
  "use strict";

  const NUS_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
  const NUS_RX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
  const NUS_TX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
  const SOF0 = 0x11;
  const SOF1 = 0xEF;
  const DEFAULT_BLE_CHUNK_BYTES = 20;
  const MAX_BLE_CHUNK_BYTES = 180;

  function calcLrc(bytes) {
    let s = 0;
    for (let i = 0; i < bytes.length; i++) {
      s = (s + bytes[i]) & 0xFF;
    }
    return (0x100 - s) & 0xFF;
  }

  function buildFrame(cmd, data) {
    const payload = data instanceof Uint8Array ? data : new Uint8Array(data || 0);
    const len = payload.length;
    const frame = new Uint8Array(10 + len);
    frame[0] = SOF0;
    frame[1] = SOF1;
    frame[2] = (cmd >>> 8) & 0xFF;
    frame[3] = cmd & 0xFF;
    frame[4] = 0;
    frame[5] = 0;
    frame[6] = (len >>> 8) & 0xFF;
    frame[7] = len & 0xFF;
    frame[8] = calcLrc(frame.subarray(2, 8));
    if (len > 0) frame.set(payload, 9);
    frame[9 + len] = calcLrc(payload);
    return frame;
  }

  class FrameStreamParser {
    constructor(onFrame) {
      this._buf = new Uint8Array(0);
      this._onFrame = typeof onFrame === "function" ? onFrame : () => {};
    }

    reset() {
      this._buf = new Uint8Array(0);
    }

    push(chunk) {
      if (!chunk || !chunk.length) return;
      const incoming = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
      const next = new Uint8Array(this._buf.length + incoming.length);
      next.set(this._buf, 0);
      next.set(incoming, this._buf.length);
      this._buf = next;

      while (this._buf.length >= 2) {
        if (this._buf[0] !== SOF0 || this._buf[1] !== SOF1) {
          let sofIdx = -1;
          for (let i = 1; i < this._buf.length - 1; i++) {
            if (this._buf[i] === SOF0 && this._buf[i + 1] === SOF1) {
              sofIdx = i;
              break;
            }
          }
          if (sofIdx === -1) {
            const keepLast = this._buf[this._buf.length - 1] === SOF0 ? 1 : 0;
            this._buf = keepLast ? this._buf.subarray(this._buf.length - 1).slice() : new Uint8Array(0);
            return;
          }
          this._buf = this._buf.subarray(sofIdx);
        }

        if (this._buf.length < 9) return;
        const hdr = this._buf.subarray(2, 8);
        if (calcLrc(hdr) !== this._buf[8]) {
          this._buf = this._buf.subarray(2);
          continue;
        }
        const cmd = (this._buf[2] << 8) | this._buf[3];
        const status = (this._buf[4] << 8) | this._buf[5];
        const dlen = (this._buf[6] << 8) | this._buf[7];
        const total = 10 + dlen;
        if (this._buf.length < total) return;

        const data = this._buf.subarray(9, 9 + dlen).slice();
        const dataLrc = this._buf[9 + dlen];
        this._buf = this._buf.subarray(total);
        if (calcLrc(data) === dataLrc) {
          this._onFrame({ cmd, status, data });
        }
      }
    }
  }

  function createTransport() {
    let mode = null; // "ble" | "serial" | null
    let deviceName = "";
    let lastRttMs = 0;
    let disconnectCb = null;
    let busyLock = Promise.resolve();
    let waiters = [];
    let bleChunkBytes = DEFAULT_BLE_CHUNK_BYTES;

    // BLE state
    let bleDevice = null;
    let bleServer = null;
    let bleRx = null;
    let bleTx = null;
    let onBleNotify = null;
    let onBleDisconnected = null;

    // Web Serial state
    let serialPort = null;
    let serialReader = null;
    let serialWriter = null;
    let serialLoopActive = false;

    const parser = new FrameStreamParser((frame) => {
      const idx = waiters.findIndex((w) => w.cmd === frame.cmd);
      const targetIdx = idx >= 0 ? idx : 0;
      if (waiters.length > 0) {
        const w = waiters.splice(targetIdx, 1)[0];
        w.resolve(frame);
      }
    });

    function clearWaiters(reason) {
      const err = new Error(reason || "Device disconnected");
      while (waiters.length) {
        waiters.shift().reject(err);
      }
      parser.reset();
    }

    function detectCapabilities() {
      const ua = typeof navigator !== "undefined" ? String(navigator.userAgent || "") : "";
      const isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && typeof navigator !== "undefined" && (navigator.maxTouchPoints || 0) > 1);
      const isBluefy = /Bluefy/i.test(ua);
      const hasBle = typeof navigator !== "undefined" && Boolean(navigator.bluetooth && typeof navigator.bluetooth.requestDevice === "function");
      const hasSerial = typeof navigator !== "undefined" && Boolean(navigator.serial && typeof navigator.serial.requestPort === "function");
      return {
        isIos,
        isBluefy,
        hasBle,
        hasSerial,
        secureContext: typeof window !== "undefined" ? Boolean(window.isSecureContext) : false,
      };
    }

    async function disconnect() {
      const prevMode = mode;
      mode = null;
      deviceName = "";
      lastRttMs = 0;
      bleChunkBytes = DEFAULT_BLE_CHUNK_BYTES;
      clearWaiters("Disconnected");

      if (bleTx && onBleNotify) {
        try { bleTx.removeEventListener("characteristicvaluechanged", onBleNotify); } catch (_) {}
        try { await bleTx.stopNotifications(); } catch (_) {}
      }
      if (bleDevice && onBleDisconnected) {
        try { bleDevice.removeEventListener("gattserverdisconnected", onBleDisconnected); } catch (_) {}
      }
      if (bleServer && bleServer.connected) {
        try { bleServer.disconnect(); } catch (_) {}
      }
      bleDevice = null;
      bleServer = null;
      bleRx = null;
      bleTx = null;
      onBleNotify = null;
      onBleDisconnected = null;

      serialLoopActive = false;
      if (serialReader) {
        try { await serialReader.cancel(); } catch (_) {}
        try { serialReader.releaseLock(); } catch (_) {}
        serialReader = null;
      }
      if (serialWriter) {
        try { await serialWriter.close(); } catch (_) {}
        try { serialWriter.releaseLock(); } catch (_) {}
        serialWriter = null;
      }
      if (serialPort) {
        try { await serialPort.close(); } catch (_) {}
        serialPort = null;
      }
      if (prevMode && typeof disconnectCb === "function") {
        try { disconnectCb(); } catch (_) {}
      }
    }

    async function writeBleWithChunkSize(bytes, chunkSize) {
      const props = bleRx.properties || {};
      const hasWithResp = typeof bleRx.writeValueWithResponse === "function" && (props.write || !props.writeWithoutResponse);
      const hasNoResp = typeof bleRx.writeValueWithoutResponse === "function" && Boolean(props.writeWithoutResponse);
      const isMultiChunk = bytes.length > chunkSize;

      for (let off = 0; off < bytes.length; off += chunkSize) {
        // Always copy with .slice() so Bluefy WKWebView never reads from byteOffset=0 on subarrays.
        const chunk = bytes.slice(off, Math.min(off + chunkSize, bytes.length));
        let usedNoResp = false;
        if (isMultiChunk) {
          if (hasWithResp) {
            try {
              await bleRx.writeValueWithResponse(chunk);
            } catch (err) {
              if (typeof bleRx.writeValue === "function") {
                await bleRx.writeValue(chunk);
              } else if (hasNoResp) {
                await bleRx.writeValueWithoutResponse(chunk);
                usedNoResp = true;
              } else {
                throw err;
              }
            }
          } else if (typeof bleRx.writeValue === "function") {
            await bleRx.writeValue(chunk);
          } else if (hasNoResp) {
            await bleRx.writeValueWithoutResponse(chunk);
            usedNoResp = true;
          } else {
            throw new Error("BLE RX characteristic is not writable");
          }
        } else if (hasNoResp) {
          try {
            await bleRx.writeValueWithoutResponse(chunk);
            usedNoResp = true;
          } catch (err) {
            if (typeof bleRx.writeValueWithResponse === "function") {
              await bleRx.writeValueWithResponse(chunk);
            } else if (typeof bleRx.writeValue === "function") {
              await bleRx.writeValue(chunk);
            } else {
              throw err;
            }
          }
        } else if (typeof bleRx.writeValueWithResponse === "function") {
          await bleRx.writeValueWithResponse(chunk);
        } else if (typeof bleRx.writeValue === "function") {
          await bleRx.writeValue(chunk);
        } else {
          throw new Error("BLE RX characteristic is not writable");
        }
        if (off + chunkSize < bytes.length) {
          await new Promise((r) => setTimeout(r, usedNoResp ? 25 : 4));
        }
      }
    }

    async function writeBytes(bytes) {
      if (mode === "ble") {
        if (!bleRx || !bleServer || !bleServer.connected) {
          throw new Error("BLE connection closed");
        }
        const chunkSize = bleChunkBytes;
        try {
          await writeBleWithChunkSize(bytes, chunkSize);
        } catch (err) {
          if (chunkSize > DEFAULT_BLE_CHUNK_BYTES) {
            bleChunkBytes = DEFAULT_BLE_CHUNK_BYTES;
            await writeBleWithChunkSize(bytes, DEFAULT_BLE_CHUNK_BYTES);
          } else {
            throw err;
          }
        }
      } else if (mode === "serial") {
        if (!serialWriter) throw new Error("USB Serial connection closed");
        await serialWriter.write(bytes);
      } else {
        throw new Error("Device not connected");
      }
    }

    async function send(cmd, data = new Uint8Array(0), timeoutMs = 4000) {
      const task = busyLock.then(async () => {
        if (!mode) throw new Error("Device not connected");
        const activeMode = mode;
        const frame = buildFrame(cmd, data);
        const t0 = performance.now();
        const respPromise = new Promise((resolve, reject) => {
          const entry = {
            cmd,
            resolve: (val) => {
              clearTimeout(timer);
              resolve(val);
            },
            reject: (err) => {
              clearTimeout(timer);
              reject(err);
            },
          };
          const timer = setTimeout(() => {
            const i = waiters.indexOf(entry);
            if (i >= 0) waiters.splice(i, 1);
            reject(new Error(`Timeout waiting for cmd ${cmd} (${frame.length}B over ${activeMode})`));
          }, Math.max(500, timeoutMs));
          waiters.push(entry);
        });
        await writeBytes(frame);
        const resp = await respPromise;
        lastRttMs = Math.round((performance.now() - t0) * 10) / 10;
        return resp;
      });
      busyLock = task.catch(() => {});
      return task;
    }

    async function connectBle() {
      const caps = detectCapabilities();
      if (!caps.hasBle) {
        throw new Error(caps.isIos ? "iOS Safari does not support Web Bluetooth; open this page in Bluefy." : "Web Bluetooth is unavailable in this browser.");
      }
      await disconnect();
      let dev = null;
      try {
        dev = await navigator.bluetooth.requestDevice({
          filters: [{ services: [NUS_SERVICE_UUID] }, { namePrefix: "Chameleon" }],
          optionalServices: [NUS_SERVICE_UUID],
        });
      } catch (err) {
        // User cancel should bubble immediately; only fallback when filter syntax is rejected.
        if (err && err.name === "NotFoundError") throw err;
        dev = await navigator.bluetooth.requestDevice({
          acceptAllDevices: true,
          optionalServices: [NUS_SERVICE_UUID],
        });
      }

      const server = await dev.gatt.connect();
      const service = await server.getPrimaryService(NUS_SERVICE_UUID);
      const rx = await service.getCharacteristic(NUS_RX_UUID);
      const tx = await service.getCharacteristic(NUS_TX_UUID);

      bleDevice = dev;
      bleServer = server;
      bleRx = rx;
      bleTx = tx;
      bleChunkBytes = DEFAULT_BLE_CHUNK_BYTES;
      deviceName = dev.name || "ChameleonUltra BLE";
      mode = "ble";

      onBleNotify = (ev) => {
        const dv = ev && ev.target ? ev.target.value : null;
        if (!dv) return;
        parser.push(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));
      };
      onBleDisconnected = () => {
        if (mode === "ble") {
          mode = null;
          clearWaiters("Bluetooth connection dropped");
          if (typeof disconnectCb === "function") disconnectCb();
        }
      };

      tx.addEventListener("characteristicvaluechanged", onBleNotify);
      dev.addEventListener("gattserverdisconnected", onBleDisconnected);
      await tx.startNotifications();
      return { mode, deviceName };
    }

    async function connectSerial({ unfiltered = false } = {}) {
      const caps = detectCapabilities();
      if (!caps.hasSerial) {
        throw new Error("Web Serial requires desktop Chrome or Edge.");
      }
      await disconnect();
      const reqOpts = unfiltered
        ? {}
        : { filters: [{ usbVendorId: 0x6868, usbProductId: 0x8686 }] };
      let port;
      try {
        port = await navigator.serial.requestPort(reqOpts);
      } catch (err) {
        if (!unfiltered && err && err.name === "NotFoundError") {
          throw err;
        }
        throw err;
      }

      await port.open({ baudRate: 115200 });
      try {
        await port.setSignals({ dataTerminalReady: true, requestToSend: true });
      } catch (_) {}

      serialPort = port;
      serialWriter = port.writable.getWriter();
      serialReader = port.readable.getReader();
      serialLoopActive = true;
      mode = "serial";
      deviceName = "ChameleonUltra USB";

      (async () => {
        try {
          while (serialLoopActive && serialReader) {
            const { value, done } = await serialReader.read();
            if (done) break;
            if (value) parser.push(value);
          }
        } catch (_) {
          // Port closed or unplugged
        } finally {
          if (mode === "serial") {
            mode = null;
            clearWaiters("USB connection closed");
            if (typeof disconnectCb === "function") disconnectCb();
          }
        }
      })();

      return { mode, deviceName };
    }

    return {
      detectCapabilities,
      connectBle,
      connectSerial,
      disconnect,
      send,
      isConnected: () => Boolean(mode),
      getMode: () => mode,
      getDeviceName: () => deviceName,
      getRttMs: () => lastRttMs,
      setBleChunkBytes: (n) => {
        const val = Number(n);
        if (!Number.isFinite(val)) return bleChunkBytes;
        bleChunkBytes = Math.max(DEFAULT_BLE_CHUNK_BYTES, Math.min(MAX_BLE_CHUNK_BYTES, Math.floor(val)));
        return bleChunkBytes;
      },
      getBleChunkBytes: () => bleChunkBytes,
      setOnDisconnect: (cb) => { disconnectCb = cb; },
    };
  }

  const exported = {
    NUS_SERVICE_UUID,
    NUS_RX_UUID,
    NUS_TX_UUID,
    calcLrc,
    buildFrame,
    FrameStreamParser,
    createTransport,
  };

  if (typeof window !== "undefined") {
    window.ChameleonWebTransport = exported;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})();
