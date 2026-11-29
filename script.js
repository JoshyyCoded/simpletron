// =====================================================
// 1. FIND THINGS ON THE PAGE
// =====================================================
const memoryDiv    = document.getElementById("memory");
const programBox   = document.getElementById("program");
const accEl        = document.getElementById("acc");
const counterEl    = document.getElementById("counter");
const instrEl      = document.getElementById("instr");
const explainerEl  = document.getElementById("explainer");
const outputEl     = document.getElementById("output");

// =====================================================
// 2. THE COMPUTER'S PARTS (its "state")
// =====================================================
let memory = new Array(100).fill(0);   // 100 boxes, all start at 0
let accumulator = 0;                   // the calculator screen
let counter = 0;                       // which instruction is next
let instrRegister = 0;                 // the instruction running now
let loaded = false;                    // did we copy the program into memory yet?
let halted = false;                    // has the program stopped?
let outputText = "";                   // everything shown in the Screen Output

const MAX_STEPS = 5000;                // safety limit for endless loops
const NUMBER_PATTERN = /^[+-]?\d{1,4}$/; // a sign (optional) + 1 to 4 digits
// The dictionary: instruction word -> operation code
const OPCODES = {
  READ: 10,      WRITE: 11,
  LOAD: 20,      STORE: 21,
  ADD: 30,       SUBTRACT: 31,
  DIVIDE: 32,    MULTIPLY: 33,
  BRANCH: 40,    BRANCHNEG: 41,
  BRANCHZERO: 42, HALT: 43
};

// Translate ONE line of text into a number.
// Returns { value: 1007 } if it worked, or { error: "..." } if not.
function translateLine(text) {

  // Case 1: already machine code, like +1007 or 5
  if (NUMBER_PATTERN.test(text)) {
    return { value: parseInt(text, 10) };
  }

  // Case 2: assembly, like "READ 07". Split into words.
  const parts = text.split(/\s+/);
  const word = parts[0].toUpperCase();      // "read" becomes "READ"

  if (!(word in OPCODES)) {
    return { error: '"' + parts[0] + '" is not an instruction word.' };
  }

  // HALT does not need a box number, so default to 0
  let operandText = parts[1];
  if (operandText === undefined) {
    if (word === "HALT") operandText = "0";
    else return { error: word + " needs a box number, like " + word + " 07." };
  }

  if (parts.length > 2) {
    return { error: "Too many things on this line. Use one word and one number." };
  }

  if (!/^\d{1,2}$/.test(operandText)) {
    return { error: '"' + operandText + '" is not a valid box number (use 00 to 99).' };
  }

  // READ (10) and box 07 becomes 10 * 100 + 7 = 1007
  return { value: OPCODES[word] * 100 + parseInt(operandText, 10) };
}

const cells = [];                      // will hold the 100 memory box elements

// =====================================================
// 3. SMALL HELPER FUNCTIONS
// =====================================================

// 8 becomes "+0008", -5 becomes "-0005"
function formatWord(n) {
  const sign = n < 0 ? "-" : "+";
  return sign + String(Math.abs(n)).padStart(4, "0");
}

// 7 becomes "07"
function formatAddr(n) {
  return String(n).padStart(2, "0");
}

// A Simpletron number must stay between -9999 and +9999
function fitsInWord(n) {
  return n >= -9999 && n <= 9999;
}

// =====================================================
// 4. BUILD THE MEMORY GRID (the 100 boxes)
// =====================================================
function buildMemoryGrid() {
  for (let i = 0; i < 100; i++) {
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.innerHTML = `<span class="addr">${formatAddr(i)}</span>
                      <span class="val">+0000</span>`;
    memoryDiv.appendChild(cell);
    cells.push(cell);                  // remember it so we can update it later
  }
}

// =====================================================
// 5. REDRAW THE SCREEN FROM THE CURRENT STATE
// =====================================================
function updateScreen() {
  accEl.textContent     = formatWord(accumulator);
  counterEl.textContent = formatAddr(counter);
  instrEl.textContent   = formatWord(instrRegister);

  for (let i = 0; i < 100; i++) {
    cells[i].querySelector(".val").textContent = formatWord(memory[i]);
    cells[i].classList.remove("active");
  }

  // Glow the box of the NEXT instruction
  if (loaded && !halted && counter < 100) {
    cells[counter].classList.add("active");
  }

  outputEl.textContent = outputText || "Waiting for the program to run...";
}

// =====================================================
// 6. ERRORS
// =====================================================
function fail(message) {
  halted = true;
  explainerEl.textContent = "Error: " + message;
  outputText += "*** " + message + " ***\n";
  updateScreen();
  return false;
}

// =====================================================
// 7. LOAD THE PROGRAM FROM THE TEXT BOX INTO MEMORY
// =====================================================
function loadProgram() {
  memory.fill(0);
  accumulator = 0;
  counter = 0;
  instrRegister = 0;
  outputText = "";
  halted = false;
  loaded = false;

  const lines = programBox.value.split("\n");
  let address = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].split(";")[0].trim();   // remove ; comments and spaces
    if (line === "") continue;                    // skip empty lines

    if (address > 99) {
      return fail("Your program is longer than 100 lines.");
    }
        const result = translateLine(line);
    if (result.error) {
      return fail("Line " + (i + 1) + ": " + result.error);
    }

    memory[address] = result.value;
    address++;
  }

  loaded = true;
  return true;
}

// =====================================================
// 8. RUN ONE INSTRUCTION (the heart of the computer)
// =====================================================
function step() {
  if (!loaded) {
    if (!loadProgram()) return false;
  }
  if (halted) return false;

  // Fetch: grab the instruction the counter points to
  instrRegister = memory[counter];

  // Decode: split +1007 into operation code (10) and operand (07)
  const opcode  = Math.floor(Math.abs(instrRegister) / 100);
  const operand = Math.abs(instrRegister) % 100;
  const shown   = formatWord(instrRegister);

  let jumped = false;   // did a BRANCH change the counter?
  let explain = "";

  // Execute: do what the operation code says
  switch (opcode) {

    case 10: {  // READ
      const answer = prompt("Enter a number for memory box " + formatAddr(operand) + ":");
      if (answer === null) return fail("You cancelled the input.");
      const text = answer.trim();
      if (!NUMBER_PATTERN.test(text)) {
        return fail('"' + text + '" is not a valid number (use up to 4 digits).');
      }
      memory[operand] = parseInt(text, 10);
      outputText += "Input: " + formatWord(memory[operand]) + "\n";
      explain = "READ - asked you for a number and stored it in box " + formatAddr(operand) + ".";
      break;
    }

    case 11:    // WRITE
      outputText += formatWord(memory[operand]) + "\n";
      explain = "WRITE - showed the number in box " + formatAddr(operand) + " on the screen.";
      break;

    case 20:    // LOAD
      accumulator = memory[operand];
      explain = "LOAD - copied the number in box " + formatAddr(operand) +
                " into the accumulator. It is now " + formatWord(accumulator) + ".";
      break;

    case 21:    // STORE
      memory[operand] = accumulator;
      explain = "STORE - copied the accumulator (" + formatWord(accumulator) +
                ") into box " + formatAddr(operand) + ".";
      break;

    case 30: {  // ADD
      const result = accumulator + memory[operand];
      if (!fitsInWord(result)) return fail("Overflow! The answer " + result + " is too big.");
      accumulator = result;
      explain = "ADD - added box " + formatAddr(operand) + " to the accumulator. It is now " +
                formatWord(accumulator) + ".";
      break;
    }

    case 31: {  // SUBTRACT
      const result = accumulator - memory[operand];
      if (!fitsInWord(result)) return fail("Overflow! The answer " + result + " is too big.");
      accumulator = result;
      explain = "SUBTRACT - subtracted box " + formatAddr(operand) + " from the accumulator. It is now " +
                formatWord(accumulator) + ".";
      break;
    }

    case 32: {  // DIVIDE
      if (memory[operand] === 0) {
        return fail("You tried to divide by zero (box " + formatAddr(operand) + " is 0).");
      }
      accumulator = Math.trunc(accumulator / memory[operand]);
      explain = "DIVIDE - divided the accumulator by box " + formatAddr(operand) +
                ". It is now " + formatWord(accumulator) + ".";
      break;
    }

    case 33: {  // MULTIPLY
      const result = accumulator * memory[operand];
      if (!fitsInWord(result)) return fail("Overflow! The answer " + result + " is too big.");
      accumulator = result;
      explain = "MULTIPLY - multiplied the accumulator by box " + formatAddr(operand) +
                ". It is now " + formatWord(accumulator) + ".";
      break;
    }

    case 40:    // BRANCH
      counter = operand;
      jumped = true;
      explain = "BRANCH - jumped to instruction " + formatAddr(operand) + ".";
      break;

    case 41:    // BRANCHNEG
      if (accumulator < 0) {
        counter = operand;
        jumped = true;
        explain = "BRANCHNEG - the accumulator is negative, so it jumped to " + formatAddr(operand) + ".";
      } else {
        explain = "BRANCHNEG - the accumulator is not negative, so it did not jump.";
      }
      break;

    case 42:    // BRANCHZERO
      if (accumulator === 0) {
        counter = operand;
        jumped = true;
        explain = "BRANCHZERO - the accumulator is zero, so it jumped to " + formatAddr(operand) + ".";
      } else {
        explain = "BRANCHZERO - the accumulator is not zero, so it did not jump.";
      }
      break;

    case 43:    // HALT
      halted = true;
      outputText += "*** Program finished ***\n";
      explain = "HALT - the program has stopped. Press Reset to run it again.";
      break;

    default:
      return fail('"' + shown + '" is not a valid instruction (unknown code ' + opcode + ").");
  }

  // Move the counter to the next instruction (unless we jumped or stopped)
  if (!jumped && !halted) counter++;

  if (!halted && counter > 99) {
    return fail("The program ran past the end of memory. Did you forget HALT?");
  }

  explainerEl.textContent = shown + " - " + explain;
  updateScreen();
  return !halted;   // true = keep going, false = stopped
}

// =====================================================
// 9. RUN EVERYTHING, AND RESET
// =====================================================
function run() {
  let count = 0;
  while (step()) {
    count++;
    if (count >= MAX_STEPS) {
      fail("Too many steps. Maybe your program loops forever?");
      break;
    }
  }
}

function reset() {
  memory.fill(0);
  accumulator = 0;
  counter = 0;
  instrRegister = 0;
  loaded = false;
  halted = false;
  outputText = "";
  explainerEl.textContent = "Press Step to run the first instruction.";
  updateScreen();
}

// =====================================================
// 10. CONNECT THE BUTTONS
// =====================================================
document.getElementById("btn-run").addEventListener("click", run);
document.getElementById("btn-step").addEventListener("click", step);
document.getElementById("btn-reset").addEventListener("click", reset);

// If you edit the program text, start fresh
programBox.addEventListener("input", reset);

// =====================================================
// 11. START UP
// =====================================================
buildMemoryGrid();
updateScreen();