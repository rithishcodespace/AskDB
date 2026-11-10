import React, { useMemo } from 'react';

/**
 * Parses inline markdown: bold, italic, inline code, and URLs.
 */
function renderInlineMarkdown(text) {
  if (!text) return null;

  // Tokenize bold (**text**), inline code (`code`), and links
  const regex = /(\*\*.*?\*\*|`.*?`|\[.*?\]\(.*?\)|\*.*?\*)/g;
  const parts = text.split(regex);

  return parts.map((part, idx) => {
    if (!part) return null;

    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded-md bg-purple-50/80 border border-purple-100 px-1.5 py-0.5 font-mono text-[12.5px] text-purple-700 font-medium"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length >= 2) {
      return (
        <em key={idx} className="italic text-slate-800">
          {part.slice(1, -1)}
        </em>
      );
    }

    const linkMatch = part.match(/^\[(.*?)\]\((.*?)\)$/);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-purple-600 hover:text-purple-700 underline underline-offset-2 font-medium"
        >
          {linkMatch[1]}
        </a>
      );
    }

    return <span key={idx}>{part}</span>;
  });
}

/**
 * FormattedMessage parses structured text into clean paragraphs, bullet points,
 * numbered lists, and code blocks with zero boxy card borders or artificial backgrounds.
 */
export default function FormattedMessage({ content }) {
  const blocks = useMemo(() => {
    if (!content) return [];
    const text = typeof content === 'string' ? content : String(content || '');

    const lines = text.split('\n');
    const result = [];
    let currentList = null;
    let inCodeBlock = false;
    let codeBuffer = [];
    let codeLang = '';

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      // Fenced Code Block start/end
      if (trimmed.startsWith('```')) {
        if (inCodeBlock) {
          result.push({
            type: 'code',
            language: codeLang,
            content: codeBuffer.join('\n'),
          });
          codeBuffer = [];
          codeLang = '';
          inCodeBlock = false;
        } else {
          if (currentList) {
            result.push(currentList);
            currentList = null;
          }
          inCodeBlock = true;
          codeLang = trimmed.replace('```', '').trim() || 'sql';
        }
        continue;
      }

      if (inCodeBlock) {
        codeBuffer.push(line);
        continue;
      }

      // Empty line closes active lists
      if (!trimmed) {
        if (currentList) {
          result.push(currentList);
          currentList = null;
        }
        continue;
      }

      // Headings
      if (trimmed.startsWith('### ')) {
        if (currentList) {
          result.push(currentList);
          currentList = null;
        }
        result.push({ type: 'h3', content: trimmed.replace(/^###\s+/, '') });
        continue;
      }
      if (trimmed.startsWith('## ')) {
        if (currentList) {
          result.push(currentList);
          currentList = null;
        }
        result.push({ type: 'h2', content: trimmed.replace(/^##\s+/, '') });
        continue;
      }
      if (trimmed.startsWith('# ')) {
        if (currentList) {
          result.push(currentList);
          currentList = null;
        }
        result.push({ type: 'h1', content: trimmed.replace(/^#\s+/, '') });
        continue;
      }

      // Unordered List Items: "- ", "* "
      const ulMatch = line.match(/^(\s*)[-*]\s+(.*)$/);
      if (ulMatch) {
        if (!currentList || currentList.type !== 'ul') {
          if (currentList) result.push(currentList);
          currentList = { type: 'ul', items: [] };
        }
        currentList.items.push(ulMatch[2]);
        continue;
      }

      // Ordered List Items: "1. ", "2. "
      const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
      if (olMatch) {
        if (!currentList || currentList.type !== 'ol') {
          if (currentList) result.push(currentList);
          currentList = { type: 'ol', items: [] };
        }
        currentList.items.push(olMatch[2]);
        continue;
      }

      // Regular Paragraph text
      if (currentList) {
        result.push(currentList);
        currentList = null;
      }
      result.push({ type: 'p', content: line });
    }

    if (inCodeBlock && codeBuffer.length > 0) {
      result.push({
        type: 'code',
        language: codeLang,
        content: codeBuffer.join('\n'),
      });
    }
    if (currentList) {
      result.push(currentList);
    }

    return result;
  }, [content]);

  if (!blocks || blocks.length === 0) return null;

  return (
    <div className="space-y-2.5 text-[14px] sm:text-[14.5px] leading-relaxed text-slate-800 font-sans select-text">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'h1':
            return (
              <h1 key={idx} className="text-[17px] font-bold text-slate-900 mt-3 mb-1">
                {renderInlineMarkdown(block.content)}
              </h1>
            );
          case 'h2':
            return (
              <h2 key={idx} className="text-[15.5px] font-bold text-slate-900 mt-2.5 mb-1">
                {renderInlineMarkdown(block.content)}
              </h2>
            );
          case 'h3':
            return (
              <h3 key={idx} className="text-[14.5px] font-bold text-slate-900 mt-2 mb-1">
                {renderInlineMarkdown(block.content)}
              </h3>
            );
          case 'ul':
            return (
              <ul key={idx} className="space-y-1.5 pl-5 list-disc text-slate-700">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="leading-snug">
                    {renderInlineMarkdown(item)}
                  </li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={idx} className="space-y-1.5 pl-5 list-decimal text-slate-700">
                {block.items.map((item, itemIdx) => (
                  <li key={itemIdx} className="leading-snug">
                    {renderInlineMarkdown(item)}
                  </li>
                ))}
              </ol>
            );
          case 'code':
            return (
              <div
                key={idx}
                className="my-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-slate-100 font-mono text-[12.5px] shadow-2xs"
              >
                {block.language && (
                  <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950/60 px-3.5 py-1.5 text-[11px] font-semibold text-slate-400">
                    <span>{block.language.toUpperCase()}</span>
                  </div>
                )}
                <pre className="p-3.5 overflow-x-auto leading-relaxed">
                  <code>{block.content}</code>
                </pre>
              </div>
            );
          case 'p':
          default:
            return (
              <p key={idx} className="leading-relaxed">
                {renderInlineMarkdown(block.content)}
              </p>
            );
        }
      })}
    </div>
  );
}

