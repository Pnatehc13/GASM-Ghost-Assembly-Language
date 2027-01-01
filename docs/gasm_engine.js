/* GASM_LANG Web Engine — faithful JS port of gasm.h, assembler.c, and vm.c.
 * Zero external dependencies. Runs in both browsers and Node.js.
 */
(function (global) {
  "use strict";

  // Memory layout (16 MB) — matches gasm.h
  const MEM_SIZE      = 16 * 1024 * 1024;
  const CODE_START    = 0x000000;
  const CODE_SIZE     = 1 * 1024 * 1024;
  const DATA_START    = 0x100000;
  const DATA_SIZE     = 1 * 1024 * 1024;
  const GLOBALS_TOP   = DATA_START + DATA_SIZE;
  const HEAP_START    = 0x200000;
  const HEAP_SIZE     = 10 * 1024 * 1024;
  const STACK_START   = 0xC00000;
  const STACK_SIZE    = 2 * 1024 * 1024;
  const STACK_TOP     = STACK_START + STACK_SIZE;
  const SCREEN_W      = 320;
  const SCREEN_H      = 240;
  const VRAM_START    = 0xE00000;
  const VRAM_SIZE     = SCREEN_W * SCREEN_H;
  const BACK_BUFFER   = VRAM_START + VRAM_SIZE;
  const INPUT_START   = 0xF00000;
  const PALETTE_START = 0xF00100;
  const MAX_STR_TABLE = 1024 * 1024;

  // Opcode definitions: [op, name, hasarg, size, isflow]
  const OPCODE_DEFS = [
    [0,  "HALT",      0, 1, 1],
    [1,  "PUSH",      1, 2, 0],
    [2,  "POP",       0, 1, 0],
    [3,  "ADD",       0, 1, 0],
    [4,  "SUB",       0, 1, 0],
    [5,  "MUL",       0, 1, 0],
    [6,  "DIV",       0, 1, 0],
    [7,  "STORE",     1, 2, 0],
    [8,  "LOAD",      1, 2, 0],
    [9,  "JMP",       1, 2, 1],
    [10, "CMP",       0, 1, 0],
    [11, "PRINT",     0, 1, 0],
    [12, "JE",        1, 2, 1],
    [13, "DUP",       0, 1, 0],
    [14, "DUP2",      0, 1, 0],
    [15, "SWAP",      0, 1, 0],
    [16, "PRINT_C",   0, 1, 0],
    [17, "PRINT_STR", 0, 1, 0],
    [18, "READ_INT",  0, 1, 0],
    [19, "FUNC",      0, 0, 0],
    [20, "CALL",      1, 2, 1],
    [21, "RET",       0, 1, 1],
    [22, "JNE",       1, 2, 1],
    [23, "LABEL",     0, 0, 0],
    [24, "DRAW",      0, 1, 0],
    [25, "SLEEP",     0, 1, 0],
    [26, "CLS",       0, 1, 0],
    [27, "SHOW",      0, 1, 0],
    [28, "RAND",      0, 1, 0],
    [29, "KEY",       0, 1, 0],
    [30, "INCLUDE",   1, 0, 0],
    [31, "POKE",      0, 1, 0],
    [32, "PEEK",      0, 1, 0],
    [33, "GETSP",     0, 1, 0],
    [34, "GETBP",     0, 1, 0],
    [35, "AND",       0, 1, 0],
    [36, "OR",        0, 1, 0],
    [37, "NOT",       0, 1, 0],
    [38, "XOR",       0, 1, 0],
    [39, "SHL",       0, 1, 0],
    [40, "SHR",       0, 1, 0],
    [41, "MOD",       0, 1, 0],
    [42, "PEEKL",     1, 2, 0],
    [43, "POKEL",     1, 2, 0],
    [44, "PEEK8",     0, 1, 0],
    [45, "POKE8",     0, 1, 0],
    [46, "JL",        1, 2, 1],
    [47, "JG",        1, 2, 1],
    [48, "JLE",       1, 2, 1],
    [49, "JGE",       1, 2, 1],
    [50, "FOPEN",     0, 1, 0],
    [51, "FCLOSE",    0, 1, 0],
    [52, "FREAD",     0, 1, 0],
    [53, "FWRITE",    0, 1, 0],
    [54, "FSEEK",     0, 1, 0],
    [55, "FTELL",     0, 1, 0],
    [56, "FSIZE",     0, 1, 0],
    [57, "FEOF",      0, 1, 0],
    [58, "MALLOC",    0, 1, 0],
    [59, "FREE",      0, 1, 0],
    [60, "MEMCPY",    0, 1, 0],
    [61, "MEMSET",    0, 1, 0],
    [62, "MUL_FIXED", 0, 1, 0],
    [63, "DIV_FIXED", 0, 1, 0],
    [64, "GETBB",     0, 1, 0],
    [65, "BLIT",      0, 1, 0],
    [66, "TICKS",     0, 1, 0],
    [67, "FILLRECT",  0, 1, 0],
  ];

  const OCT = [];
  const OP_BY_NAME = new Map();
  for (const [op, name, hasarg, size, isflow] of OPCODE_DEFS) {
    const info = { op, name, hasarg, size, isflow };
    OCT[op] = info;
    OP_BY_NAME.set(name, info);
  }

  const JUMP_OPS = new Set([9, 12, 20, 22, 46, 47, 48, 49]);
  const REG_OPS = new Set([7, 8]);

  function stripComment(line) {
    let inStr = false;
    let inChr = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === "\\" && (inStr || inChr) && i + 1 < line.length) {
        i++;
        continue;
      }
      if (ch === '"' && !inChr) inStr = !inStr;
      else if (ch === "'" && !inStr) inChr = !inChr;
      else if (ch === ";" && !inStr && !inChr) return line.slice(0, i);
    }
    return line;
  }

  function isIntLiteral(s) {
    return /^[+-]?\d+$/.test(s);
  }

  function unescapeString(raw) {
    const end = raw.length >= 2 && raw[raw.length - 1] === '"' ? raw.length - 1 : raw.length;
    const bytes = [];
    for (let i = 1; i < end; i++) {
      if (raw[i] === "\\" && i + 1 < end) {
        const nxt = raw[i + 1];
        if (nxt === "n") { bytes.push(10); i++; continue; }
        if (nxt === "t") { bytes.push(9); i++; continue; }
        if (nxt === "r") { bytes.push(13); i++; continue; }
        if (nxt === "\\") { bytes.push(92); i++; continue; }
        if (nxt === '"') { bytes.push(34); i++; continue; }
        if (nxt === "0") { bytes.push(0); i++; continue; }
      }
      bytes.push(raw.charCodeAt(i) & 0xFF);
    }
    return bytes;
  }

  function parseCharLiteral(s) {
    if (s[1] === "\\" && s.length >= 3) {
      const nxt = s[2];
      if (nxt === "n") return 10;
      if (nxt === "t") return 9;
      if (nxt === "r") return 13;
      if (nxt === "\\") return 92;
      if (nxt === "'") return 39;
      if (nxt === "0") return 0;
      return s.charCodeAt(2) & 0xFF;
    }
    return s.charCodeAt(1) & 0xFF;
  }

  function splitFirstToken(line) {
    const m = line.match(/^\s*(\S+)(?:\s+(.*))?$/);
    if (!m) return null;
    return [m[1], m[2] ? m[2].trim() : ""];
  }

  function assemble(source, includes) {
    const incMap = includes || {};
    const globals = new Map();
    const symtab = new Map();
    const strTable = [];
    const strOffsets = new Map();
    let currentGlobalOffset = 0;
    let csize = 0;
    let strPtr = 0;
    let included = new Set();

    function getOrAddString(raw) {
      const bytes = unescapeString(raw);
      // Match C strcmp behavior (stop at first NUL byte)
      const nulIdx = bytes.indexOf(0);
      const clean = nulIdx >= 0 ? bytes.slice(0, nulIdx) : bytes;
      const key = clean.join(",");
      if (strOffsets.has(key)) return DATA_START + strOffsets.get(key);
      if (strPtr + clean.length + 1 > MAX_STR_TABLE) {
        throw new Error("String table overflow!");
      }
      const addr = DATA_START + strPtr;
      strOffsets.set(key, strPtr);
      for (const b of clean) strTable.push(b);
      strTable.push(0);
      strPtr += clean.length + 1;
      return addr;
    }

    function pass1(text, origin) {
      const lines = text.split(/\r?\n/);
      for (let ln = 0; ln < lines.length; ln++) {
        const clean = stripComment(lines[ln]);
        const parsed = splitFirstToken(clean);
        if (!parsed) continue;
        const [token, rest] = parsed;

        if (token.startsWith("global_")) {
          if (globals.size >= 256) throw new Error(`${origin}:${ln + 1}: Too many global variables`);
          const sizeTok = rest.split(/\s+/)[0];
          const count = sizeTok ? parseInt(sizeTok, 10) : 1;
          if (!Number.isFinite(count) || count <= 0) {
            throw new Error(`${origin}:${ln + 1}: Invalid size for global '${token}'`);
          }
          if (currentGlobalOffset + 4 * count > DATA_SIZE) {
            throw new Error(`${origin}:${ln + 1}: Global data overflow at '${token}'`);
          }
          currentGlobalOffset += 4 * count;
          globals.set(token, GLOBALS_TOP - currentGlobalOffset);
          continue;
        }

        if (token[0] === "[") {
          csize += 4;
          continue;
        }

        const info = OP_BY_NAME.get(token);
        if (!info) {
          throw new Error(`${origin}:${ln + 1}: Unknown opcode '${token}'`);
        }
        csize += info.size * 4;

        if (info.op === 30) { // INCLUDE
          if (!rest) throw new Error(`${origin}:${ln + 1}: INCLUDE missing filename`);
          if (!included.has(rest)) {
            if (!(rest in incMap)) {
              throw new Error(`${origin}:${ln + 1}: Included file not found: '${rest}'`);
            }
            included.add(rest);
            pass1(incMap[rest], rest);
          }
        } else if (rest && (info.op === 19 || info.op === 23)) { // FUNC / LABEL
          if (symtab.size >= 10000) throw new Error(`${origin}:${ln + 1}: Symbol table full`);
          symtab.set(rest, csize);
        }
      }
    }

    const words = [];

    function pass2(text, origin) {
      const lines = text.split(/\r?\n/);
      for (let ln = 0; ln < lines.length; ln++) {
        const clean = stripComment(lines[ln]);
        const parsed = splitFirstToken(clean);
        if (!parsed) continue;
        const [token, argStr] = parsed;

        if (token.startsWith("global_")) continue;
        const info = OP_BY_NAME.get(token);
        if (!info) throw new Error(`${origin}:${ln + 1}: Unknown opcode '${token}'`);

        if (info.op === 30) { // INCLUDE
          if (!argStr) throw new Error(`${origin}:${ln + 1}: INCLUDE missing filename`);
          if (!included.has(argStr)) {
            included.add(argStr);
            pass2(incMap[argStr], argStr);
          }
          continue;
        }
        if (info.op === 19 || info.op === 23) continue; // FUNC / LABEL

        words.push(info.op | 0);
        if (info.hasarg) {
          let arg = 0;
          if (argStr) {
            if (argStr.length >= 2 && argStr[0] === "[" && argStr[argStr.length - 1] === "]") {
              const name = argStr.slice(1, -1);
              if (globals.has(name)) {
                arg = globals.get(name);
              } else {
                throw new Error(`${origin}:${ln + 1}: Unknown global '${argStr}'`);
              }
            } else if (REG_OPS.has(info.op)) {
              if (isIntLiteral(argStr)) {
                arg = parseInt(argStr, 10) | 0;
              } else if (argStr.length === 1 && argStr >= "A" && argStr <= "Z") {
                arg = argStr.charCodeAt(0) - 65;
              } else {
                throw new Error(`${origin}:${ln + 1}: Invalid register '${argStr}'`);
              }
            } else if (argStr[0] === "'") {
              arg = parseCharLiteral(argStr);
            } else if (argStr[0] === '"') {
              arg = getOrAddString(argStr);
            } else if (JUMP_OPS.has(info.op)) {
              if (symtab.has(argStr)) {
                arg = symtab.get(argStr);
              } else if (isIntLiteral(argStr)) {
                arg = parseInt(argStr, 10) | 0;
              } else {
                throw new Error(`${origin}:${ln + 1}: Undefined label '${argStr}'`);
              }
            } else {
              arg = parseInt(argStr, 10) | 0;
            }
          }
          words.push(arg | 0);
        }
      }
    }

    pass1(source, "main.gasm");
    included = new Set();
    pass2(source, "main.gasm");

    const code = new Uint8Array(words.length * 4);
    const dv = new DataView(code.buffer);
    for (let i = 0; i < words.length; i++) {
      dv.setInt32(i * 4, words[i], true);
    }

    return {
      code,
      strings: new Uint8Array(strTable),
      codeSize: code.length,
      stringBytes: strTable.length,
      labelCount: symtab.size,
      globalCount: globals.size,
      instructionCount: words.length,
    };
  }

  function decodeBase64(b64) {
    if (typeof atob === "function") {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, "base64"));
  }

  function buildPresetPalette(preset) {
    const pal = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let r = i, g = i, b = i;
      if (preset === "rgb332") {
        r = Math.round(((i >> 5) & 7) * 255 / 7);
        g = Math.round(((i >> 2) & 7) * 255 / 7);
        b = Math.round((i & 3) * 255 / 3);
      } else if (preset === "green") {
        r = Math.floor(i * 0.18);
        g = Math.min(255, Math.floor(i * 1.05));
        b = Math.floor(i * 0.25);
      } else if (preset === "amber") {
        r = Math.min(255, Math.floor(i * 1.05));
        g = Math.floor(i * 0.68);
        b = Math.floor(i * 0.1);
      } else if (preset === "synth") {
        if (i < 64) {
          r = 10 + (i >> 1); g = 0; b = 40 + i * 2;
        } else if (i < 128) {
          r = 42 + (i - 64) * 3; g = 0; b = 168;
        } else if (i < 192) {
          r = 234; g = (i - 128) * 2; b = 168 - (i - 128) * 2;
        } else {
          r = 255; g = 128 + (i - 192) * 2; b = 40 + (i - 192) * 3;
        }
      }
      pal[i] = ((r & 255) << 16) | ((g & 255) << 8) | (b & 255);
    }
    return pal;
  }

  class GasmVM {
    constructor(options) {
      const opts = options || {};
      this.onOutput = opts.onOutput || (() => {});
      this.onError = opts.onError || (() => {});
      this.onInputInt = opts.onInputInt || (() => {
        if (typeof prompt === "function") {
          const v = prompt("READ_INT — enter an integer:", "0");
          const n = parseInt(v, 10);
          return Number.isFinite(n) ? (n | 0) : 0;
        }
        return 0;
      });
      this.paletteMode = "auto";
      this.vfs = new Map();
      this.memBuf = new ArrayBuffer(MEM_SIZE);
      this.mem = new Uint8Array(this.memBuf);
      this.dv = new DataView(this.memBuf);
      this.reg = new Int32Array(32);
      this.palette = new Uint32Array(256);
      this.files = new Array(16).fill(null);
      this.heap = []; // sorted array of { addr, size }
      this.codeSize = 0;
      this.stringBytes = 0;
      this.reset();
    }

    loadAsset(name, bytes) {
      this.vfs.set(name, bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    }

    loadAssetsFromBase64(map) {
      if (!map) return;
      for (const [name, b64] of Object.entries(map)) {
        this.loadAsset(name, decodeBase64(b64));
      }
    }

    reset() {
      this.mem.fill(0);
      this.reg.fill(0);
      this.files.fill(null);
      this.heap = [];
      this.ip = CODE_START;
      this.sp = STACK_START;
      this.bp = STACK_START;
      this.running = true;
      this.halted = false;
      this.error = null;
      this.sleepUntil = 0;
      this.startTime = (typeof performance !== "undefined" ? performance.now() : Date.now());
      this.totalInstructions = 0;
      this.frameCounter = 0;

      // Mirror default grayscale into PALETTE_START (0xF00100)
      for (let i = 0; i < 256; i++) {
        const rgb = (i << 16) | (i << 8) | i;
        this.palette[i] = rgb;
        this.dv.setInt32(PALETTE_START + i * 4, rgb, true);
      }
    }

    loadProgram(program) {
      this.reset();
      if (program.code.length > DATA_START) {
        throw new Error("Program exceeds code region (1 MB).");
      }
      this.mem.set(program.code, CODE_START);
      this.mem.set(program.strings, DATA_START);
      this.codeSize = program.codeSize;
      this.stringBytes = program.stringBytes;
    }

    setKey(vk, down) {
      if (vk >= 0 && vk < 256) {
        this.mem[INPUT_START + vk] = down ? 1 : 0;
      }
    }

    nowMs() {
      return typeof performance !== "undefined" ? performance.now() : Date.now();
    }

    panic(msg) {
      this.error = msg;
      this.running = false;
      this.halted = true;
      this.onError(`Panic: ${msg}\n`);
      throw new Error(`Panic: ${msg}`);
    }

    read32(addr) {
      if (addr < 0 || addr + 4 > MEM_SIZE) this.panic("Access Out of Bounds!!");
      return this.dv.getInt32(addr, true);
    }

    write32(addr, val) {
      if (addr < 0 || addr + 4 > MEM_SIZE) this.panic("Access Out of Bounds!");
      this.dv.setInt32(addr, val | 0, true);
    }

    read8(addr) {
      if (addr < 0 || addr >= MEM_SIZE) this.panic("Access Out of Bounds (8-bit read)!");
      return this.mem[addr];
    }

    write8(addr, val) {
      if (addr < 0 || addr >= MEM_SIZE) this.panic("Access Out of Bounds (8-bit write)!");
      this.mem[addr] = val & 0xFF;
    }

    push(val) {
      if (this.sp + 4 > STACK_TOP) this.panic("Stack Overflow!!");
      this.dv.setInt32(this.sp, val | 0, true);
      this.sp += 4;
    }

    pop() {
      this.sp -= 4;
      if (this.sp < STACK_START) this.panic("Stack Underflow!!");
      return this.dv.getInt32(this.sp, true);
    }

    readCStr(addr) {
      if (addr < 0 || addr >= MEM_SIZE) this.panic("Invalid string pointer!");
      let out = "";
      for (let i = addr; i < MEM_SIZE; i++) {
        const b = this.mem[i];
        if (b === 0) return out;
        out += String.fromCharCode(b);
      }
      this.panic("Unterminated string!");
    }

    malloc(rawSize) {
      if (rawSize <= 0) this.panic("MALLOC: Size must be positive!");
      if (rawSize + 7 > HEAP_SIZE) this.panic("MALLOC: Heap Overflow!");
      const s = (rawSize + 7) & ~7;
      const heapEnd = HEAP_START + HEAP_SIZE;

      if (this.heap.length === 0) {
        this.heap.push({ addr: HEAP_START, size: s });
        return HEAP_START;
      }
      if (this.heap[0].addr !== HEAP_START && s <= this.heap[0].addr - HEAP_START) {
        this.heap.unshift({ addr: HEAP_START, size: s });
        return HEAP_START;
      }
      for (let i = 0; i < this.heap.length - 1; i++) {
        const end = this.heap[i].addr + this.heap[i].size;
        if (this.heap[i + 1].addr - end >= s) {
          this.heap.splice(i + 1, 0, { addr: end, size: s });
          return end;
        }
      }
      const last = this.heap[this.heap.length - 1];
      const nextAddr = last.addr + last.size;
      if (nextAddr + s > heapEnd) this.panic("MALLOC: Heap Overflow!");
      this.heap.push({ addr: nextAddr, size: s });
      return nextAddr;
    }

    free(addr) {
      for (let i = 0; i < this.heap.length; i++) {
        if (this.heap[i].addr === addr) {
          const blk = this.heap[i];
          this.mem.fill(0, blk.addr, blk.addr + blk.size);
          this.heap.splice(i, 1);
          return;
        }
      }
    }

    getHeapUsedBytes() {
      let total = 0;
      for (const blk of this.heap) total += blk.size;
      return total;
    }

    syncPalette() {
      if (this.paletteMode !== "auto") {
        this.palette.set(buildPresetPalette(this.paletteMode));
        return;
      }
      for (let i = 0; i < 256; i++) {
        this.palette[i] = this.dv.getUint32(PALETTE_START + i * 4, true) & 0xFFFFFF;
      }
    }

    renderToImageData(imgData) {
      this.syncPalette();
      const dst = imgData.data;
      const mem = this.mem;
      const pal = this.palette;
      const base = BACK_BUFFER;
      for (let i = 0, p = 0; i < VRAM_SIZE; i++, p += 4) {
        const rgb = pal[mem[base + i]];
        dst[p]     = (rgb >> 16) & 0xFF;
        dst[p + 1] = (rgb >> 8) & 0xFF;
        dst[p + 2] = rgb & 0xFF;
        dst[p + 3] = 255;
      }
    }

    step() {
      if (!this.running) return "halt";
      const op = this.read32(this.ip);
      const info = OCT[op];
      if (!info || op === 19 || op === 23 || op === 30) {
        this.panic(`Invalid Opcode ${op} at IP ${this.ip}`);
      }
      let signal = "ok";
      this.totalInstructions++;

      switch (op) {
        case 0: // HALT
          this.running = false;
          this.halted = true;
          this.onOutput("\n[VM] Execution finished gracefully.\n");
          return "halt";

        case 1: // PUSH
          this.push(this.read32(this.ip + 4));
          break;
        case 2: // POP
          this.pop();
          break;
        case 3: { // ADD
          const a = this.pop(), b = this.pop();
          this.push((a + b) | 0);
          break;
        }
        case 4: { // SUB
          const a = this.pop(), b = this.pop();
          this.push((b - a) | 0);
          break;
        }
        case 5: { // MUL
          const a = this.pop(), b = this.pop();
          this.push(Math.imul(b, a));
          break;
        }
        case 6: { // DIV
          const a = this.pop(), b = this.pop();
          if (a === 0) this.panic("Division by 0");
          this.push((b / a) | 0);
          break;
        }
        case 7: { // STORE
          const ri = this.read32(this.ip + 4);
          const v = this.pop();
          if (ri < 0 || ri >= 32) this.panic("Register access out of bounds!");
          this.reg[ri] = v;
          break;
        }
        case 8: { // LOAD
          const ri = this.read32(this.ip + 4);
          if (ri < 0 || ri >= 32) this.panic("Register access out of bounds!");
          this.push(this.reg[ri]);
          break;
        }
        case 9: // JMP
          this.ip = this.read32(this.ip + 4);
          break;
        case 10: { // CMP
          const a = this.pop(), b = this.pop();
          this.push(a === b ? 1 : 0);
          break;
        }
        case 11: { // PRINT
          this.onOutput(`>> ${this.pop()}\n`);
          break;
        }
        case 12: { // JE
          const target = this.read32(this.ip + 4);
          const b = this.pop(), a = this.pop();
          this.ip = (a === b) ? target : (this.ip + 8);
          break;
        }
        case 13: { // DUP
          if (this.sp - 4 < STACK_START) this.panic("Stack Underflow!!");
          this.push(this.dv.getInt32(this.sp - 4, true));
          break;
        }
        case 14: { // DUP2
          const a = this.pop(), b = this.pop();
          this.push(b); this.push(a); this.push(b); this.push(a);
          break;
        }
        case 15: { // SWAP
          const a = this.pop(), b = this.pop();
          this.push(a); this.push(b);
          break;
        }
        case 16: { // PRINT_C
          this.onOutput(String.fromCharCode(this.pop() & 0xFF));
          break;
        }
        case 17: { // PRINT_STR
          const addr = this.pop();
          if (addr < 0 || addr >= MEM_SIZE) this.panic("PRINT_STR: Address out of bounds!");
          let out = "";
          for (let i = addr; i < MEM_SIZE; i++) {
            const b = this.mem[i];
            if (b === 0) break;
            const c = String.fromCharCode(b);
            if (c === "%" && i + 1 < MEM_SIZE) {
              const fmt = String.fromCharCode(this.mem[i + 1]);
              if (fmt === "d") { out += String(this.pop()); i++; continue; }
              if (fmt === "c") { out += String.fromCharCode(this.pop() & 0xFF); i++; continue; }
              if (fmt === "s") { out += this.readCStr(this.pop()); i++; continue; }
            }
            out += c;
          }
          this.onOutput(out);
          break;
        }
        case 18: // READ_INT
          this.push(this.onInputInt() | 0);
          break;
        case 20: { // CALL
          const target = this.read32(this.ip + 4);
          this.push(this.bp);
          this.push(this.ip + 8);
          this.bp = this.sp;
          this.ip = target;
          break;
        }
        case 21: { // RET
          this.sp = this.bp;
          this.ip = this.pop();
          this.bp = this.pop();
          break;
        }
        case 22: { // JNE
          const target = this.read32(this.ip + 4);
          const b = this.pop(), a = this.pop();
          this.ip = (a !== b) ? target : (this.ip + 8);
          break;
        }
        case 24: { // DRAW
          const c = this.pop(), y = this.pop(), x = this.pop();
          if (x >= 0 && x < SCREEN_W && y >= 0 && y < SCREEN_H) {
            this.mem[BACK_BUFFER + y * SCREEN_W + x] = c & 0xFF;
          }
          break;
        }
        case 25: { // SLEEP
          const ms = this.pop();
          if (ms > 0) {
            this.sleepUntil = this.nowMs() + ms;
            signal = "sleep";
          }
          break;
        }
        case 26: // CLS
          this.mem.fill(0, BACK_BUFFER, BACK_BUFFER + VRAM_SIZE);
          break;
        case 27: // SHOW
          this.frameCounter++;
          signal = "show";
          break;
        case 28: { // RAND
          const u = this.pop(), l = this.pop();
          if (u <= l) this.panic("RAND: Upper bound must be greater than lower bound!");
          this.push(l + Math.floor(Math.random() * (u - l + 1)));
          break;
        }
        case 29: { // KEY
          const k = this.pop();
          this.push(k >= 0 && k < 256 ? this.mem[INPUT_START + k] : 0);
          break;
        }
        case 31: { // POKE
          const v = this.pop(), a = this.pop();
          this.write32(a, v);
          break;
        }
        case 32: { // PEEK
          this.push(this.read32(this.pop()));
          break;
        }
        case 33: // GETSP
          this.push(this.sp);
          break;
        case 34: // GETBP
          this.push(this.bp);
          break;
        case 35: { // AND
          const a = this.pop(), b = this.pop();
          this.push(b & a);
          break;
        }
        case 36: { // OR
          const a = this.pop(), b = this.pop();
          this.push(b | a);
          break;
        }
        case 37: // NOT
          this.push(~this.pop());
          break;
        case 38: { // XOR
          const a = this.pop(), b = this.pop();
          this.push(b ^ a);
          break;
        }
        case 39: { // SHL
          const amt = this.pop(), val = this.pop();
          this.push(val << amt);
          break;
        }
        case 40: { // SHR
          const amt = this.pop(), val = this.pop();
          this.push(val >> amt);
          break;
        }
        case 41: { // MOD
          const a = this.pop(), b = this.pop();
          if (a === 0) this.panic("MOD: Division by zero");
          this.push((b % a) | 0);
          break;
        }
        case 42: { // PEEKL
          const off = this.read32(this.ip + 4);
          this.push(this.read32(this.bp + off));
          break;
        }
        case 43: { // POKEL
          const off = this.read32(this.ip + 4);
          this.write32(this.bp + off, this.pop());
          break;
        }
        case 44: // PEEK8
          this.push(this.read8(this.pop()));
          break;
        case 45: { // POKE8
          const v = this.pop(), a = this.pop();
          this.write8(a, v);
          break;
        }
        case 46: { // JL
          const target = this.read32(this.ip + 4);
          const a = this.pop(), b = this.pop();
          this.ip = (b < a) ? target : (this.ip + 8);
          break;
        }
        case 47: { // JG
          const target = this.read32(this.ip + 4);
          const a = this.pop(), b = this.pop();
          this.ip = (b > a) ? target : (this.ip + 8);
          break;
        }
        case 48: { // JLE
          const target = this.read32(this.ip + 4);
          const a = this.pop(), b = this.pop();
          this.ip = (b <= a) ? target : (this.ip + 8);
          break;
        }
        case 49: { // JGE
          const target = this.read32(this.ip + 4);
          const a = this.pop(), b = this.pop();
          this.ip = (b >= a) ? target : (this.ip + 8);
          break;
        }
        case 50: { // FOPEN
          const modeAddr = this.pop(), pathAddr = this.pop();
          const mode = this.readCStr(modeAddr);
          const path = this.readCStr(pathAddr);
          const slot = this.files.indexOf(null);
          if (slot === -1) this.panic("TOO many files!!");
          const isWrite = mode.includes("w") || mode.includes("a");
          if (isWrite) {
            const existing = mode.includes("a") && this.vfs.has(path) ? this.vfs.get(path) : new Uint8Array(0);
            this.vfs.set(path, existing);
            this.files[slot] = { name: path, pos: mode.includes("a") ? existing.length : 0, eof: false };
            this.push(slot);
          } else {
            if (!this.vfs.has(path)) { this.push(-1); break; }
            this.files[slot] = { name: path, pos: 0, eof: false };
            this.push(slot);
          }
          break;
        }
        case 51: { // FCLOSE
          const i = this.pop();
          if (i < 0 || i > 15 || !this.files[i]) this.panic("INVALID");
          this.files[i] = null;
          break;
        }
        case 52: { // FREAD
          const c = this.pop(), dest = this.pop(), ind = this.pop();
          if (ind < 0 || ind > 15 || !this.files[ind]) this.panic("INVALID");
          if (c < 0 || dest < 0 || dest + c > MEM_SIZE) this.panic("MEM out of bounds");
          const f = this.files[ind];
          const data = this.vfs.get(f.name) || new Uint8Array(0);
          const avail = Math.max(0, data.length - f.pos);
          const n = Math.min(c, avail);
          if (n > 0) this.mem.set(data.subarray(f.pos, f.pos + n), dest);
          f.pos += n;
          if (n < c) f.eof = true;
          this.push(n);
          break;
        }
        case 53: { // FWRITE
          const c = this.pop(), src = this.pop(), ind = this.pop();
          if (ind < 0 || ind > 15 || !this.files[ind]) this.panic("INVALID");
          if (c < 0 || src < 0 || src + c > MEM_SIZE) this.panic("MEM out of bounds");
          const f = this.files[ind];
          let data = this.vfs.get(f.name) || new Uint8Array(0);
          const end = f.pos + c;
          if (end > data.length) {
            const grown = new Uint8Array(end);
            grown.set(data);
            data = grown;
            this.vfs.set(f.name, data);
          }
          data.set(this.mem.subarray(src, src + c), f.pos);
          f.pos = end;
          this.push(0);
          break;
        }
        case 54: { // FSEEK
          const origin = this.pop(), offset = this.pop(), ind = this.pop();
          if (origin < 0 || origin > 2) this.panic("FSEEK: Invalid origin");
          if (ind < 0 || ind > 15 || !this.files[ind]) this.panic("INVALID");
          const f = this.files[ind];
          const data = this.vfs.get(f.name) || new Uint8Array(0);
          const base = origin === 0 ? 0 : (origin === 1 ? f.pos : data.length);
          f.pos = Math.max(0, base + offset);
          f.eof = false;
          break;
        }
        case 55: { // FTELL
          const ind = this.pop();
          if (ind < 0 || ind > 15 || !this.files[ind]) this.panic("INVALID");
          this.push(this.files[ind].pos | 0);
          break;
        }
        case 56: { // FSIZE
          const ind = this.pop();
          if (ind < 0 || ind > 15 || !this.files[ind]) this.panic("INVALID");
          const data = this.vfs.get(this.files[ind].name) || new Uint8Array(0);
          this.push(data.length | 0);
          break;
        }
        case 57: { // FEOF
          const ind = this.pop();
          if (ind < 0 || ind > 15 || !this.files[ind]) this.panic("INVALID");
          this.push(this.files[ind].eof ? 1 : 0);
          break;
        }
        case 58: // MALLOC
          this.push(this.malloc(this.pop()));
          break;
        case 59: // FREE
          this.free(this.pop());
          break;
        case 60: { // MEMCPY (uses copyWithin — safe for overlaps like memmove)
          const size = this.pop(), dest = this.pop(), src = this.pop();
          if (size < 0 || src < 0 || dest < 0 || src + size > MEM_SIZE || dest + size > MEM_SIZE) {
            this.panic("MEMCPY: Out of bounds!");
          }
          this.mem.copyWithin(dest, src, src + size);
          break;
        }
        case 61: { // MEMSET
          const size = this.pop(), val = this.pop(), dest = this.pop();
          if (size < 0 || dest < 0 || dest + size > MEM_SIZE) {
            this.panic("MEMSET: Out of bounds!");
          }
          this.mem.fill(val & 0xFF, dest, dest + size);
          break;
        }
        case 62: { // MUL_FIXED
          const b = this.pop(), a = this.pop();
          const res = (BigInt(a) * BigInt(b)) >> 16n;
          this.push(Number(BigInt.asIntN(32, res)));
          break;
        }
        case 63: { // DIV_FIXED
          const b = this.pop(), a = this.pop();
          if (b === 0) this.panic("DIV_FIXED: Division by zero");
          const res = (BigInt(a) << 16n) / BigInt(b);
          this.push(Number(BigInt.asIntN(32, res)));
          break;
        }
        case 64: // GETBB
          this.push(BACK_BUFFER);
          break;
        case 65: { // BLIT
          const a = this.pop(), h = this.pop(), w = this.pop(), x = this.pop(), y = this.pop();
          if (w <= 0 || h <= 0) break;
          if (a < 0 || a + w * h > MEM_SIZE) this.panic("BLIT: Source out of bounds!");
          const mem = this.mem;
          for (let r = 0; r < h; r++) {
            const sy = y + r;
            if (sy < 0 || sy >= SCREEN_H) continue;
            const rowDst = BACK_BUFFER + sy * SCREEN_W;
            const rowSrc = a + r * w;
            for (let c = 0; c < w; c++) {
              const sx = x + c;
              if (sx < 0 || sx >= SCREEN_W) continue;
              const col = mem[rowSrc + c];
              if (col !== 0) mem[rowDst + sx] = col;
            }
          }
          break;
        }
        case 66: { // TICKS
          this.push(((this.nowMs() - this.startTime) | 0));
          break;
        }
        case 67: { // FILLRECT
          const c = this.pop() & 0xFF, h = this.pop(), w = this.pop(), x = this.pop(), y = this.pop();
          if (w <= 0 || h <= 0) break;
          const x0 = Math.max(0, x);
          const x1 = Math.min(SCREEN_W, x + w);
          const y0 = Math.max(0, y);
          const y1 = Math.min(SCREEN_H, y + h);
          if (x0 >= x1 || y0 >= y1) break;
          const mem = this.mem;
          for (let sy = y0; sy < y1; sy++) {
            const start = BACK_BUFFER + sy * SCREEN_W + x0;
            mem.fill(c, start, start + (x1 - x0));
          }
          break;
        }
        default:
          this.panic(`Unhandled Opcode ${op}`);
      }

      if (!info.isflow) {
        this.ip += info.size * 4;
      }
      return signal;
    }

    runSlice(maxInstrs) {
      if (!this.running) return "halt";
      if (this.sleepUntil > 0 && this.nowMs() < this.sleepUntil) {
        return "sleep";
      }
      this.sleepUntil = 0;
      for (let i = 0; i < maxInstrs; i++) {
        const sig = this.step();
        if (sig !== "ok") return sig;
      }
      return "budget";
    }
  }

  const api = {
    SCREEN_W, SCREEN_H,
    CODE_START, DATA_START, GLOBALS_TOP, HEAP_START, HEAP_SIZE,
    STACK_START, STACK_TOP, VRAM_START, BACK_BUFFER, INPUT_START, PALETTE_START,
    OCT,
    assemble,
    GasmVM,
    buildPresetPalette,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (global) {
    global.GasmEngine = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
