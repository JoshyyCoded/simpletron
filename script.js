// Find the empty memory area on the page
const memoryDiv = document.getElementById("memory");

// Repeat 100 times: make one memory box each time
for (let i = 0; i < 100; i++) {
  const cell = document.createElement("div");
  cell.className = "cell";
  cell.id = "cell-" + i;

  // Turn 7 into "07", leave 42 as "42"
  const address = String(i).padStart(2, "0");

  cell.innerHTML = `<span class="addr">${address}</span>
                    <span class="val">+0000</span>`;

  memoryDiv.appendChild(cell);
}