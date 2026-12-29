import React from "react";
function inline(text) {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g)
    .map((part, index) =>
      part.startsWith("**") ? (
        <strong key={index}>{part.slice(2, -2)}</strong>
      ) : part.startsWith("`") ? (
        <code key={index}>{part.slice(1, -1)}</code>
      ) : part.startsWith("*") && part.endsWith("*") ? (
        <em key={index}>{part.slice(1, -1)}</em>
      ) : (
        part
      ),
    );
}
export function RichText({ text = "" }) {
  const lines = String(text).split("\n");
  const blocks = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const key = index;
    if (line.startsWith("```")) {
      const code = [];
      while (++index < lines.length && !lines[index].startsWith("```"))
        code.push(lines[index]);
      blocks.push(<pre key={key}>{code.join("\n")}</pre>);
    } else if (
      line.includes("|") &&
      /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[index + 1] || "")
    ) {
      const cells = (value) =>
        value
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((cell) => cell.trim());
      const header = cells(line);
      const rows = [];
      index += 2;
      while (index < lines.length && lines[index].includes("|"))
        rows.push(cells(lines[index++]));
      index--;
      blocks.push(
        <div className="table-scroll" key={key}>
          <table>
            <thead>
              <tr>
                {header.map((cell, i) => (
                  <th key={i}>{inline(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{inline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (/^#{1,6}\s/.test(line))
      blocks.push(<h3 key={key}>{inline(line.replace(/^#+\s/, ""))}</h3>);
    else if (/^\s*[-*•]\s/.test(line) || /^\s*\d+\.\s/.test(line)) {
      const items = [line.replace(/^\s*(?:[-*•]|\d+\.)\s/, "")];
      while (
        index + 1 < lines.length &&
        /^\s*(?:[-*•]|\d+\.)\s/.test(lines[index + 1])
      )
        items.push(lines[++index].replace(/^\s*(?:[-*•]|\d+\.)\s/, ""));
      const Tag = /^\s*\d+\./.test(line) ? "ol" : "ul";
      blocks.push(
        <Tag key={key}>
          {items.map((item, i) => (
            <li key={i}>{inline(item)}</li>
          ))}
        </Tag>,
      );
    } else if (line.startsWith(">"))
      blocks.push(
        <blockquote key={key}>{inline(line.replace(/^>\s?/, ""))}</blockquote>,
      );
    else if (line.trim()) blocks.push(<p key={key}>{inline(line)}</p>);
  }
  return <div className="rich-text">{blocks}</div>;
}
