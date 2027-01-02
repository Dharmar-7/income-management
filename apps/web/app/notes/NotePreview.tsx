'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

// The note's markdown preview. Kept in its own file so the markdown libraries
// only load when someone opens Preview (NotesManager imports it lazily).
export default function NotePreview({ content, onToggle }: { content: string; onToggle: (lineIndex: number) => void }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        input: ({ checked, ...props }) => {
          // Find the line index of this checkbox in content
          const lines = content.split('\n');
          const checkboxLines = lines
            .map((l, i) => ({ l, i }))
            .filter(({ l }) => /- \[[ x]\]/i.test(l));
          const idx = checked
            ? checkboxLines.findIndex(({ l }) => /- \[x\]/i.test(l))
            : checkboxLines.findIndex(({ l }) => /- \[ \]/.test(l));
          const lineIndex = idx >= 0 ? checkboxLines[idx].i : -1;
          return (
            <input
              type="checkbox"
              checked={!!checked}
              onChange={() => lineIndex >= 0 && onToggle(lineIndex)}
              className="cursor-pointer mr-1"
              {...props}
            />
          );
        },
      }}
    >
      {content}
    </ReactMarkdown>
  );
}
