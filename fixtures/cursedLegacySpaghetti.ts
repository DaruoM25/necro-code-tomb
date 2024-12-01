/** Cursed legacy spaghetti: nested loops and switches, no mirror test. */

export function processLedger(rows: number[][], mode: number, flags: string): number {
  let total = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    for (let j = 0; j < row.length; j++) {
      const cell = row[j] ?? 0;
      switch (mode) {
        case 0:
          if (cell > 10 && cell < 100) {
            total += cell;
          } else if (cell >= 100 || cell < 0) {
            total -= 1;
          }
          break;
        case 1:
          for (let k = 0; k < cell && k < 5; k++) {
            if (flags.includes("a") || flags.includes("b")) {
              total += k;
            } else if (flags.includes("c") && k % 2 === 0) {
              total -= k;
            }
          }
          break;
        case 2:
          switch (flags.length) {
            case 0:
              total += cell > 0 ? 1 : -1;
              break;
            case 1:
              total += cell ? 2 : 3;
              break;
            case 2:
              while (cell > 0 && total < 1000) {
                total += 7;
                if (total % 3 === 0 || total % 5 === 0) break;
              }
              break;
            default:
              total += i > j ? i : j;
          }
          break;
        case 3:
          try {
            if (cell === 0) throw new Error("zero");
            total += 100 / cell;
          } catch {
            total = flags === "" ? 0 : total;
          }
          break;
        default:
          do {
            total += 1;
          } while (total < 3 && cell > 1);
      }
    }
  }
  return total;
}
