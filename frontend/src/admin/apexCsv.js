const OPTION_COLUMNS = ["option_1", "option_2", "option_3", "option_4"];

function parseRows(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some(Boolean)) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") endCell();
    else if (char === "\n") endRow();
    else cell += char;
  }
  endRow();
  return rows;
}

// Same columns as the LMS quiz import: question, option_1 to option_4, correct_option (1-4).
export function parseQuestionsCsv(text) {
  const [header = [], ...rows] = parseRows(text);
  const columns = header.map((name) => name.toLowerCase());
  const missing = ["question", "option_1", "option_2", "correct_option"].filter((name) => !columns.includes(name));
  if (missing.length) return { questions: [], issues: [`The CSV is missing these columns: ${missing.join(", ")}.`] };
  if (!rows.length) return { questions: [], issues: ["The CSV has no questions."] };

  const issues = [];
  const questions = rows.map((row, index) => {
    const read = (name) => row[columns.indexOf(name)] || "";
    const options = OPTION_COLUMNS.map(read);
    const correct = Number(read("correct_option")) - 1;
    if (!read("question") || options.filter(Boolean).length < 2 || !options[correct]) {
      issues.push(`Question ${index + 1}: fill in the question, its options, and a correct_option from 1 to 4.`);
    }
    return { text: read("question"), options, correct };
  });
  return { questions, issues };
}
