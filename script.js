// =====================================================
// 0. SHOW SCRIPT ERRORS ON THE PAGE (so nothing fails silently)
// =====================================================
window.addEventListener("error", (e) => {
  const bar = document.createElement("div");
  bar.className = "errorbar";
  bar.textContent = "Script error: " + e.message + " (line " + e.lineno +
    "). Press Ctrl+Shift+R. Make sure index.html, style.css and script.js are all the newest versions.";
  document.body.prepend(bar);
});

// =====================================================
// 1. FIND THINGS ON THE PAGE
// =====================================================
const $ = (id) => document.getElementById(id);

const memoryDiv   = $("memory");
const programBox  = $("program");
const accEl       = $("acc");
const counterEl   = $("counter");
const instrEl     = $("instr");
const opcodeEl    = $("opcode");
const operandEl   = $("operand");
const stepsEl     = $("steps");
const explainerEl = $("explainer");
const outputEl    = $("output");
const runBtn      = $("btn-run");
const speedEl     = $("speed");
const soundBox    = $("opt-sound");
const animBox     = $("opt-anim");
const themeBtn    = $("btn-theme");
const listEl      = $("program-list");
const watchInput  = $("watch-addr");
const watchChain  = $("watch-chain");
const watchBars   = $("watch-bars");
const dumpEl      = $("dump");
const fileInput   = $("file-input");

// =====================================================
// 2. THE COMPUTER'S PARTS (its "state")
// =====================================================
let memory = new Array(100).fill(0);
let accumulator = 0;
let counter = 0;
let instrRegister = 0;
let loaded = false;
let halted = false;
let outputText = "";
let stepCount = 0;

let undoStack = [];
let breakpoints = new Set();
let watchAddr = 9;
let watchLog = [0];

let running = false;
let runToken = 0;
let animMs = 500;

const MAX_STEPS = 5000;
const NUMBER_PATTERN = /^[+-]?\d{1,4}$/;
const cells = [];

// The professor's official instructions
const OPCODES = {
  READ: 10,   WRITE: 11,
  LOADM: 20,  STORE: 21,  LOADI: 22,
  ADDM: 30,   SUBM: 31,   DIVM: 32,  MODM: 33,  MULM: 34,
  ADDI: 35,   SUBI: 36,   DIVI: 37,  MODI: 38,  MULI: 39,
  JMP: 40,    JN: 41,     JZ: 42,    HALT: 43
};

// Older names still work: they point to the official ones
const ALIASES = {
  LOAD: "LOADM",  ADD: "ADDM",  SUBTRACT: "SUBM",
  DIVIDE: "DIVM", MULTIPLY: "MULM",
  BRANCH: "JMP",  BRANCHNEG: "JN",  BRANCHZERO: "JZ"
};

// Reverse dictionary: 10 -> "READ"
const NAMES = {};
for (const word in OPCODES) {
  NAMES[OPCODES[word]] = word;
}

// =====================================================
// 3. EXAMPLE PROGRAMS
// =====================================================
const SAMPLES = {
  "Professor sample 1 (add two numbers)": `00 1007 ; Read A
01 1008 ; Read B
02 2007 ; LoadM A
03 3008 ; AddM B
04 2109 ; Store C
05 1109 ; Write C
06 4300 ; Halt
07 0000 ; A
08 0000 ; B
09 0000 ; C`,

  "Add two numbers (mixed style)": `READ 07      ; assembly words
READ 08
+2007         ; machine code
+3008
STORE 09
WRITE 09
HALT`,

  "Largest of two numbers": `READ 10
READ 11
LOADM 10
SUBM 11       ; a - b
JN 07         ; negative means b is bigger
WRITE 10
HALT
WRITE 11
HALT`,

  "Count from 1 to 10": `LOADM 07      ; get the counter
ADDM 08       ; add 1
STORE 07
WRITE 07
SUBM 09       ; counter - 10
JN 00         ; not at 10 yet? go back
HALT
+0000         ; box 07: the counter
+0001         ; box 08: the number one
+0010         ; box 09: the limit`,

  "Divide two numbers (try 0)": `READ 07
READ 08
LOADM 07
DIVM 08
STORE 09
WRITE 09
HALT`,

  "Exercise 1: even or odd": `READ 12       ; read the number
LOADM 12
MODI 02       ; remainder after dividing by 2
JZ 06         ; remainder 0 means even
LOADI 00      ; odd: answer is 0
JMP 07
LOADI 01      ; 06: even, answer is 1
STORE 13      ; 07
WRITE 13
HALT`,

  "Exercise 2: sum of 10 numbers": `LOADI 00
STORE 20      ; sum = 0
STORE 21      ; count = 0
READ 22       ; 03: loop starts here
LOADM 20
ADDM 22
STORE 20      ; sum = sum + number
LOADM 21
ADDI 01
STORE 21      ; count = count + 1
SUBI 10       ; count - 10
JN 03         ; fewer than 10 read? go again
WRITE 20
HALT`,

  "Exercise 3: largest of 10 numbers": `READ 20       ; first number
LOADM 20
STORE 21      ; largest = first number
LOADI 01
STORE 22      ; count = 1
READ 20       ; 05: loop starts here
LOADM 21
SUBM 20       ; largest - number
JN 10         ; negative means the new number is bigger
JMP 12
LOADM 20      ; 10
STORE 21      ; largest = number
LOADM 22      ; 12
ADDI 01
STORE 22
SUBI 10
JN 05
WRITE 21
HALT`
};

// =====================================================
// 4. SMALL HELPERS
// =====================================================
function formatWord(n) {
  const sign = n < 0 ? "-" : "+";
  return sign + String(Math.abs(n)).padStart(4, "0");
}

function formatAddr(n) {
  return String(n).padStart(2, "0");
}

function fitsInWord(n) {
  return n >= -9999 && n <= 9999;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// =====================================================
// 5. SOUND
// =====================================================
let audioCtx = null;

function beep(freq, seconds = 0.07, type = "square") {
  if (!soundBox.checked) return;
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + seconds);
  } catch (e) {
    // If sound fails, stay silent
  }
}

// =====================================================
// 6. THEME (dark / light)
// =====================================================
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  themeBtn.textContent = theme === "light" ? "Switch to chalkboard mode" : "Switch to paper mode";
  try { localStorage.setItem("simpletron-theme", theme); } catch (e) {}
}

function initTheme() {
  let theme = "dark";
  try { theme = localStorage.getItem("simpletron-theme") || "dark"; } catch (e) {}
  applyTheme(theme);
}

// =====================================================
// 7. ANIMATIONS
// =====================================================
function flash(el) {
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
}

function flyChip(fromEl, toEl, text) {
  if (animMs < 30) return;
  const a = fromEl.getBoundingClientRect();
  const b = toEl.getBoundingClientRect();
  const chip = document.createElement("div");
  chip.className = "chip";
  chip.textContent = text;
  document.body.appendChild(chip);

  const move = chip.animate(
    [
      { transform: `translate(${a.left}px, ${a.top}px) scale(1)`,   opacity: 1 },
      { transform: `translate(${b.left}px, ${b.top}px) scale(1.2)`, opacity: 0.9 }
    ],
    { duration: animMs, easing: "ease-in-out" }
  );
  move.onfinish = () => chip.remove();
}

function playAnim(anim) {
  if (!anim || !animBox.checked) return;
  if (anim.from) flyChip(anim.from, anim.to, anim.text);
  setTimeout(() => flash(anim.to), anim.from ? animMs : 0);
}

// =====================================================
// 8. BUILD THE MEMORY GRID
// =====================================================
function buildMemoryGrid() {
  for (let i = 0; i < 100; i++) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.title = "Click to set a breakpoint";
    cell.innerHTML = `<span class="addr">${formatAddr(i)}</span>
                      <span class="val">+0000</span>`;

    cell.addEventListener("click", () => {
      if (breakpoints.has(i)) breakpoints.delete(i);
      else breakpoints.add(i);
      updateScreen();
    });

    memoryDiv.appendChild(cell);
    cells.push(cell);
  }
}

// =====================================================
// 9. REDRAW THE SCREEN
// =====================================================
function renderWatch() {
  watchChain.textContent = "Box " + formatAddr(watchAddr) + ":  " +
                           watchLog.map(formatWord).join("  →  ");
  watchBars.innerHTML = "";
  for (const v of watchLog.slice(-20)) {
    const bar = document.createElement("div");
    bar.className = "bar" + (v < 0 ? " neg" : "");
    bar.style.height = (6 + (Math.log10(Math.abs(v) + 1) / 4) * 50) + "px";
    bar.title = formatWord(v);
    watchBars.appendChild(bar);
  }
}

// One register line for the dump: label left, value right
function dumpLine(label, value) {
  return (label + ":").padEnd(22) + String(value).padStart(5) + "\n";
}

// The whole dump as text, like the professor's sample
function buildDump() {
  const op  = Math.floor(Math.abs(instrRegister) / 100);
  const opr = Math.abs(instrRegister) % 100;

  let text = "REGISTERS:\n";
  text += dumpLine("accumulator",         formatWord(accumulator));
  text += dumpLine("programCounter",      formatAddr(counter));
  text += dumpLine("instructionRegister", formatWord(instrRegister));
  text += dumpLine("operationCode",       formatAddr(op));
  text += dumpLine("operand",             formatAddr(opr));

  text += "\nMEMORY:\n";
  text += "  " + Array.from({ length: 10 }, (_, c) => String(c).padStart(8)).join("") + "\n";

  for (let r = 0; r < 10; r++) {
    let row = String(r * 10).padStart(2, "0");
    for (let c = 0; c < 10; c++) {
      row += formatWord(memory[r * 10 + c]).padStart(8);
    }
    text += row + "\n";
  }
  return text;
}

function updateScreen() {
  accEl.textContent     = formatWord(accumulator);
  counterEl.textContent = formatAddr(counter);
  instrEl.textContent   = formatWord(instrRegister);
  opcodeEl.textContent  = formatAddr(Math.floor(Math.abs(instrRegister) / 100));
  operandEl.textContent = formatAddr(Math.abs(instrRegister) % 100);
  stepsEl.textContent   = stepCount;

  for (let i = 0; i < 100; i++) {
    cells[i].querySelector(".val").textContent = formatWord(memory[i]);
    cells[i].classList.toggle("active", loaded && !halted && i === counter);
    cells[i].classList.toggle("bp", breakpoints.has(i));
    cells[i].classList.toggle("watched", i === watchAddr);
  }

  outputEl.textContent = outputText || "Waiting for the program to run...";
  dumpEl.textContent = buildDump();
  renderWatch();
}

// =====================================================
// 10. ERRORS (with a helpful tip)
// =====================================================
function fail(message, hint = "") {
  halted = true;
  explainerEl.classList.add("error");
  explainerEl.textContent = "Error: " + message + (hint ? "  Tip: " + hint : "");
  outputText += "*** " + message + " ***\n";
  beep(110, 0.35, "sawtooth");
  updateScreen();
  return false;
}

// =====================================================
// 11. THE TRANSLATOR (words or numbers -> numbers)
// =====================================================
function translateLine(text) {
  if (NUMBER_PATTERN.test(text)) {
    return { value: parseInt(text, 10) };
  }

  const parts = text.split(/\s+/);
  let word = parts[0].toUpperCase();
  if (word in ALIASES) word = ALIASES[word];     // LOAD becomes LOADM

  if (!(word in OPCODES)) {
    return { error: '"' + parts[0] + '" is not an instruction word.' };
  }

  let operandText = parts[1];
  if (operandText === undefined) {
    if (word === "HALT") operandText = "0";
    else return { error: word + " needs a number, like " + word + " 07." };
  }

  if (parts.length > 2) {
    return { error: "Too many things on this line. Use one word and one number." };
  }

  if (!/^\d{1,2}$/.test(operandText)) {
    return { error: '"' + operandText + '" is not a valid box number (use 00 to 99).' };
  }

  return { value: OPCODES[word] * 100 + parseInt(operandText, 10) };
}

// =====================================================
// 12. LOAD THE PROGRAM INTO MEMORY
// =====================================================
function loadProgram() {
  memory.fill(0);
  accumulator = 0;
  counter = 0;
  instrRegister = 0;
  outputText = "";
  stepCount = 0;
  undoStack = [];
  halted = false;
  loaded = false;

  const lines = programBox.value.split("\n");
  let address = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].split(";")[0].trim();
    if (line === "") continue;

    // Does the line start with an address column, like "03  3008"?
    let text = line;
    const parts = line.split(/\s+/);
    if (parts.length >= 2 && /^\d{1,2}$/.test(parts[0])) {
      address = parseInt(parts[0], 10);
      text = parts.slice(1).join(" ");
    }

    if (address > 99) {
      return fail("Your program is longer than 100 lines.", "Memory only has 100 boxes (00 to 99).");
    }

    const result = translateLine(text);
    if (result.error) {
      return fail("Line " + (i + 1) + ": " + result.error, "Check the cheat sheet for the instruction words.");
    }

    memory[address] = result.value;
    address++;
  }

  watchLog = [memory[watchAddr]];
  loaded = true;
  return true;
}

// =====================================================
// 13. SNAPSHOTS (the time machine behind Step Back)
// =====================================================
function snapshot() {
  return {
    memory: memory.slice(),
    accumulator, counter, instrRegister, outputText, stepCount,
    explain: explainerEl.textContent,
    watchLog: watchLog.slice(),
    watchAddr
  };
}

function restore(s) {
  memory = s.memory.slice();
  accumulator = s.accumulator;
  counter = s.counter;
  instrRegister = s.instrRegister;
  outputText = s.outputText;
  stepCount = s.stepCount;
  watchLog = s.watchLog.slice();
  watchAddr = s.watchAddr;
  watchInput.value = watchAddr;
  loaded = true;
  halted = false;
  explainerEl.classList.remove("error");
  explainerEl.textContent = s.explain;
  updateScreen();
}

// =====================================================
// 14. RUN ONE INSTRUCTION
// =====================================================
function step() {
  if (!loaded && !loadProgram()) return false;
  if (halted) return false;

  undoStack.push(snapshot());

  // FETCH
  instrRegister = memory[counter];

  // DECODE
  const opcode  = Math.floor(Math.abs(instrRegister) / 100);
  const operand = Math.abs(instrRegister) % 100;
  const shown   = formatWord(instrRegister);
  const box     = formatAddr(operand);
  const name    = NAMES[opcode] || "???";

  const where = "At instruction " + formatAddr(counter) + ": ";
  const oops = (message, hint) => fail(where + message, hint);

  const accBox = accEl.parentElement;
  let jumped = false;
  let explain = "";
  let anim = null;

  explainerEl.classList.remove("error");

  // EXECUTE
  switch (opcode) {

    case 10: {  // READ
      const answer = prompt("Enter a number for memory box " + box + ":");
      if (answer === null) {
        return oops("You cancelled the input.", "Press Step Back, then Step to try again.");
      }
      const text = answer.trim();
      if (!NUMBER_PATTERN.test(text)) {
        return oops('"' + text + '" is not a valid number.', "Type a whole number from -9999 to 9999.");
      }
      memory[operand] = parseInt(text, 10);
      outputText += "Input: " + formatWord(memory[operand]) + "\n";
      explain = "Asked you for a number. You typed " + formatWord(memory[operand]) +
                ", and it was stored in box " + box + ".";
      anim = { from: null, to: cells[operand], text: "" };
      break;
    }

    case 11:    // WRITE
      outputText += formatWord(memory[operand]) + "\n";
      explain = "Showed box " + box + " (" + formatWord(memory[operand]) + ") on the screen.";
      anim = { from: cells[operand], to: outputEl, text: formatWord(memory[operand]) };
      break;

    case 20:    // LOADM
      accumulator = memory[operand];
      explain = "Copied box " + box + " into the accumulator. The accumulator is now " +
                formatWord(accumulator) + ".";
      anim = { from: cells[operand], to: accBox, text: formatWord(accumulator) };
      break;

    case 21:    // STORE
      memory[operand] = accumulator;
      explain = "Copied the accumulator (" + formatWord(accumulator) + ") into box " + box + ".";
      anim = { from: accBox, to: cells[operand], text: formatWord(accumulator) };
      break;

    case 22:    // LOADI
      accumulator = operand;
      explain = "Put the number " + operand + " straight into the accumulator. It is now " +
                formatWord(accumulator) + ".";
      break;

    case 30: case 31: case 32: case 33: case 34:     // the M versions (value from a box)
    case 35: case 36: case 37: case 38: case 39: {   // the I versions (value is the operand)
      const isImmediate = opcode >= 35;
      const kind  = isImmediate ? opcode - 5 : opcode;    // 35 becomes 30, 36 becomes 31...
      const left  = accumulator;
      const right = isImmediate ? operand : memory[operand];
      const source = isImmediate ? "the number " + right
                                 : "box " + box + " (" + formatWord(right) + ")";

      if ((kind === 32 || kind === 33) && right === 0) {
        return oops("You tried to divide by zero (" + source + " is 0).",
                    "Use JZ to skip the division when the value is 0.");
      }

      let result, sym;
      if (kind === 30)      { result = left + right;             sym = "+"; }
      else if (kind === 31) { result = left - right;             sym = "-"; }
      else if (kind === 32) { result = Math.trunc(left / right); sym = "÷"; }
      else if (kind === 33) { result = left % right;             sym = "mod"; }
      else                  { result = left * right;             sym = "×"; }

      if (!fitsInWord(result)) {
        return oops("Overflow! " + left + " " + sym + " " + right + " = " + result + ", which is too big.",
                    "Simpletron numbers only go from -9999 to +9999.");
      }
      accumulator = result;
      explain = "Accumulator (" + formatWord(left) + ") " + sym + " " + source + " = " +
                formatWord(result) + ". The accumulator is now " + formatWord(result) + ".";
      anim = isImmediate ? null : { from: cells[operand], to: accBox, text: formatWord(right) };
      break;
    }

    case 40:    // JMP
      counter = operand;
      jumped = true;
      explain = "Jumped to instruction " + box + ".";
      break;

    case 41:    // JN
      if (accumulator < 0) {
        counter = operand;
        jumped = true;
        explain = "The accumulator (" + formatWord(accumulator) + ") is negative, so it jumped to " + box + ".";
      } else {
        explain = "The accumulator (" + formatWord(accumulator) + ") is not negative, so it did not jump.";
      }
      break;

    case 42:    // JZ
      if (accumulator === 0) {
        counter = operand;
        jumped = true;
        explain = "The accumulator is zero, so it jumped to " + box + ".";
      } else {
        explain = "The accumulator (" + formatWord(accumulator) + ") is not zero, so it did not jump.";
      }
      break;

    case 43:    // HALT
      halted = true;
      outputText += "*** Program finished ***\n";
      explain = "The program has stopped. Press Reset or Run to go again.";
      beep(880, 0.25, "sine");
      break;

    default:
      return oops(shown + " is not a valid instruction (operation code " + opcode + ").",
                  "Valid codes are 10, 11, 20-22, 30-39, and 40-43. Did your program forget HALT?");
  }

  // Move to the next instruction (unless we jumped)
  if (!jumped) counter++;
  stepCount++;

  if (!halted && counter > 99) {
    return oops("The program ran past the end of memory.", "Add a HALT instruction at the end.");
  }

  // Update the memory watch
  const watched = memory[watchAddr];
  if (watched !== watchLog[watchLog.length - 1]) {
    watchLog.push(watched);
    if (watchLog.length > 30) watchLog.shift();
  }

  explainerEl.textContent = shown + " = " + name + " " + box + ".  " + explain;
  updateScreen();
  playAnim(anim);
  if (opcode !== 43) beep(300 + opcode * 12);

  return !halted;
}

// =====================================================
// 15. RUN, PAUSE, STEP BACK, RESET
// =====================================================
function stopRun() {
  runToken++;
  running = false;
  runBtn.textContent = "Run";
}

async function run() {
  if (running) {
    stopRun();
    return;
  }
  if (halted) reset();

  running = true;
  runBtn.textContent = "Pause";
  const myToken = ++runToken;

  const delay = () => {
    const speed = Number(speedEl.value);
    return speed >= 10 ? 0 : 1100 - speed * 100;
  };

  let count = 0;
  let first = true;

  while (myToken === runToken) {
    if (!first && loaded && !halted && breakpoints.has(counter)) {
      explainerEl.textContent = "Paused at breakpoint " + formatAddr(counter) +
                                ". Press Run to continue, or Step to go one at a time.";
      break;
    }
    first = false;

    animMs = Math.min(500, delay() * 0.8);
    if (!step()) break;

    count++;
    if (count >= MAX_STEPS) {
      fail("Too many steps.", "Your program may loop forever. Check that a jump can eventually stop.");
      break;
    }
    await sleep(delay());
  }

  if (myToken === runToken) stopRun();
}

function stepBack() {
  stopRun();
  if (undoStack.length === 0) {
    explainerEl.classList.remove("error");
    explainerEl.textContent = "Nothing to undo yet.";
    return;
  }
  restore(undoStack.pop());
  beep(220);
}

function reset() {
  stopRun();
  memory.fill(0);
  accumulator = 0;
  counter = 0;
  instrRegister = 0;
  loaded = false;
  halted = false;
  outputText = "";
  stepCount = 0;
  undoStack = [];
  watchLog = [0];
  explainerEl.classList.remove("error");
  explainerEl.textContent = "Press Step to run the first instruction.";
  updateScreen();
}

// =====================================================
// 16. SAVE, LOAD, SHARE, FILES
// =====================================================
function readSaved() {
  try {
    return JSON.parse(localStorage.getItem("simpletron-programs")) || {};
  } catch (e) {
    return {};
  }
}

function writeSaved(obj) {
  try {
    localStorage.setItem("simpletron-programs", JSON.stringify(obj));
    return true;
  } catch (e) {
    return false;
  }
}

function refreshList() {
  listEl.innerHTML = "";

  const examples = document.createElement("optgroup");
  examples.label = "Examples";
  for (const sampleName in SAMPLES) {
    const opt = document.createElement("option");
    opt.value = "sample:" + sampleName;
    opt.textContent = sampleName;
    examples.appendChild(opt);
  }
  listEl.appendChild(examples);

  const names = Object.keys(readSaved());
  if (names.length > 0) {
    const mine = document.createElement("optgroup");
    mine.label = "My saved programs";
    for (const savedName of names) {
      const opt = document.createElement("option");
      opt.value = "saved:" + savedName;
      opt.textContent = savedName;
      mine.appendChild(opt);
    }
    listEl.appendChild(mine);
  }
}

function parseChoice() {
  const value = listEl.value;
  const cut = value.indexOf(":");
  return { kind: value.slice(0, cut), name: value.slice(cut + 1) };
}

function loadChoice() {
  const { kind, name } = parseChoice();
  const text = kind === "sample" ? SAMPLES[name] : readSaved()[name];
  if (text === undefined) return;
  programBox.value = text;
  reset();
}

function saveProgram() {
  const name = (prompt("Name for your program:") || "").trim();
  if (name === "") return;
  const saved = readSaved();
  saved[name] = programBox.value;
  if (!writeSaved(saved)) {
    explainerEl.textContent = "Could not save. Your browser may be blocking storage.";
    return;
  }
  refreshList();
  listEl.value = "saved:" + name;
  explainerEl.textContent = 'Saved as "' + name + '".';
}

function deleteProgram() {
  const { kind, name } = parseChoice();
  if (kind !== "saved") {
    explainerEl.textContent = "Examples can't be deleted. Only your saved programs can.";
    return;
  }
  if (!confirm('Delete "' + name + '"?')) return;
  const saved = readSaved();
  delete saved[name];
  writeSaved(saved);
  refreshList();
  explainerEl.textContent = 'Deleted "' + name + '".';
}

async function shareLink() {
  const url = location.origin + location.pathname + "#p=" + encodeURIComponent(programBox.value);
  try {
    await navigator.clipboard.writeText(url);
    explainerEl.textContent = "Link copied! Send it to anyone and they will see your program.";
  } catch (e) {
    prompt("Copy this link:", url);
  }
}

function loadFromLink() {
  if (location.hash.startsWith("#p=")) {
    try {
      programBox.value = decodeURIComponent(location.hash.slice(3));
    } catch (e) {
      // bad link, ignore it
    }
  }
}

// Open a .sml file from the computer into the editor
function openFile() {
  const file = fileInput.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    programBox.value = reader.result;
    reset();
    explainerEl.textContent = 'Opened "' + file.name + '". Press Run or Step.';
  };
  reader.readAsText(file);
  fileInput.value = "";
}

// Save the editor text as a .sml file
function downloadFile() {
  const blob = new Blob([programBox.value], { type: "text/plain" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "program.sml";
  link.click();
  URL.revokeObjectURL(link.href);
}

// =====================================================
// 17. CONNECT THE BUTTONS
// =====================================================
runBtn.addEventListener("click", run);
$("btn-step").addEventListener("click", () => { stopRun(); animMs = 500; step(); });
$("btn-back").addEventListener("click", stepBack);
$("btn-reset").addEventListener("click", reset);

$("btn-load").addEventListener("click", loadChoice);
$("btn-save").addEventListener("click", saveProgram);
$("btn-delete").addEventListener("click", deleteProgram);
$("btn-share").addEventListener("click", shareLink);

$("btn-open").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", openFile);
$("btn-download").addEventListener("click", downloadFile);

$("btn-clear-bp").addEventListener("click", () => { breakpoints.clear(); updateScreen(); });

themeBtn.addEventListener("click", () => {
  const now = document.documentElement.getAttribute("data-theme");
  applyTheme(now === "light" ? "dark" : "light");
});

watchInput.addEventListener("input", () => {
  let n = parseInt(watchInput.value, 10);
  if (isNaN(n)) n = 0;
  watchAddr = Math.max(0, Math.min(99, n));
  watchLog = [memory[watchAddr]];
  updateScreen();
});

programBox.addEventListener("input", reset);

// =====================================================
// 18. START UP
// =====================================================
initTheme();
buildMemoryGrid();
refreshList();
loadFromLink();
reset();