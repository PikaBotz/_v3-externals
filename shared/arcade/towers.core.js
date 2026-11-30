// "for:anya.v3:all@>=3.0.1"

export const TowersLogic = {
  config: {
    1: { entry: 500, rows: 8, cols: 4, bombs: 1 },
    2: { entry: 2500, rows: 8, cols: 3, bombs: 1 },
    3: { entry: 10000, rows: 8, cols: 2, bombs: 1 },
  },

  createBoard(rows, cols, bombs) {
    const board = [];
    for (let r = 0; r < rows; r++) {
      const row = Array.from({ length: cols }, () => ({ type: "safe", picked: false }));
      let bombCount = 0;
      while (bombCount < bombs) {
        const idx = Math.floor(Math.random() * cols);
        if (row[idx].type !== "bomb") {
          row[idx].type = "bomb";
          bombCount++;
        }
      }
      board.push(row);
    }
    return board;
  },

  getMultiplier(cols, bombs, floorsCleared) {
    if (floorsCleared === 0) return 1.0;
    const safeChance = (cols - bombs) / cols;
    const exactProb = Math.pow(safeChance, floorsCleared);
    return (1 / exactProb) * 0.95;
  },

  renderBoard(board, currentRow, revealAll = false, hitCol = -1, { raw = false } = {}) {
    let str = "";
    let rowCount = board.length;

    for (let r = board.length - 1; r >= 0; r--) {
      let rowStr = revealAll ? `${rowCount} ` : "";

      for (let c = 0; c < board[r].length; c++) {
        const tile = board[r][c];
        if (revealAll) {
          if (r === currentRow && c === hitCol) rowStr += "💥 ";
          else if (tile.type === "bomb") rowStr += "💣 ";
          else if (tile.picked) rowStr += "✅ ";
          else rowStr += "🚪 ";
        } else {
          if (r > currentRow) rowStr += "🔒 ";
          else if (r === currentRow) rowStr += "🚪 ";
          else rowStr += tile.picked ? "✅ " : "⬛ ";
        }
      }
      if (r === currentRow && !revealAll) rowStr += " ⬅️";
      str += rowStr.trim() + "\n";
      rowCount--;
    }
    return raw ? str.trim() : `\`\`\`${str.trim()}\`\`\``;
  },

  getMap(cols) {
    let mapStr = "`Reference:` ```";
    for (let i = 1; i <= cols; i++) mapStr += `${i}  `;
    return mapStr.trim() + "```";
  },
};
