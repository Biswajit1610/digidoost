import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  // Parse **bold** (allowing nested links inside), [label](url), `code`, and *italic*
  const tokens = text.split(/(\*\*[\s\S]+?\*\*|\[[^\]]+\]\([^)]+\)|`[^`]+`|\*[^*\n]+\*)/g);
  return tokens.map((tok, idx) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={idx} className="font-bold">
          {renderInline(tok.slice(2, -2))}
        </strong>
      );
    }
    const linkMatch = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const label = linkMatch[1];
      const href = linkMatch[2];
      const isActionDeepLink = /^(https:\/\/wa\.me\/|tel:|sms:|upi:\/\/)/i.test(href);
      if (isActionDeepLink) {
        return (
          <a
            key={idx}
            href={href}
            target={href.startsWith('http') ? '_blank' : undefined}
            rel={href.startsWith('http') ? 'noopener noreferrer' : undefined}
            className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
          >
            {label}
          </a>
        );
      }
      if (/^https?:\/\//i.test(href)) {
        return (
          <a
            key={idx}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="break-words font-semibold text-indigo-600 underline decoration-indigo-400/70 underline-offset-2 transition hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            {label}
          </a>
        );
      }
      return <React.Fragment key={idx}>{label}</React.Fragment>;
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={idx}
          className="break-all rounded bg-slate-200 px-1.5 py-0.5 font-mono text-xs text-slate-900 dark:bg-slate-900 dark:text-teal-300"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    if (tok.startsWith('*') && tok.endsWith('*') && tok.length > 2) {
      return (
        <em key={idx} className="italic opacity-90">
          {tok.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{tok}</React.Fragment>;
  });
}

export function MarkdownRenderer({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  return (
    <div className="min-w-0 space-y-1.5 break-words text-sm leading-relaxed">
      {lines.map((line, idx) => {
        if (!line.trim()) return <div key={idx} className="h-1" />;
        if (/^---+$/.test(line.trim())) {
          return <hr key={idx} className="my-2 border-slate-200 dark:border-slate-700" />;
        }
        if (line.startsWith('### ')) {
          return (
            <h4 key={idx} className="text-sm font-extrabold text-slate-900 dark:text-white">
              {renderInline(line.slice(4))}
            </h4>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h3 key={idx} className="text-base font-extrabold text-slate-900 dark:text-white">
              {renderInline(line.slice(3))}
            </h3>
          );
        }
        if (/^[-•*]\s+/.test(line)) {
          return (
            <div key={idx} className="flex min-w-0 items-start gap-2 pl-1">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
              <span className="min-w-0 flex-1 break-words">{renderInline(line.replace(/^[-•*]\s+/, ''))}</span>
            </div>
          );
        }
        return (
          <p key={idx} className="min-w-0 break-words">
            {renderInline(line)}
          </p>
        );
      })}
    </div>
  );
}
