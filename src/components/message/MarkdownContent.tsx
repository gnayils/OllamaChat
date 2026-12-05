import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import ExternalLink from '../ExternalLink';

const MarkdownContent: React.FC<{ content: string }> = ({ content }) => (
  <ReactMarkdown
    remarkPlugins={[remarkGfm, remarkMath]}
    rehypePlugins={[rehypeKatex]}
    components={{
      a: ({ href, children }) => <ExternalLink href={href}>{children}</ExternalLink>,
      p: ({ children }) => <p className="mb-3 last:mb-0">{children}</p>,
      table: ({ children }) => (
        <div className="overflow-x-auto my-4">
          <table className="border-collapse border border-border-primary min-w-full">
            {children}
          </table>
        </div>
      ),
      thead: ({ children }) => (
        <thead className="bg-table-header-bg">{children}</thead>
      ),
      th: ({ children }) => (
        <th className="border border-border-primary px-4 py-2 text-left font-semibold">{children}</th>
      ),
      tr: ({ children }) => (
        <tr className="hover:bg-table-row-hover-bg">{children}</tr>
      ),
      td: ({ children }) => (
        <td className="border border-border-primary px-4 py-2">{children}</td>
      ),
      code: ({ children }) => (
        <code className="bg-code-inline-bg px-1.5 py-0.5 rounded-md text-sm font-mono inline-block">
          {children}
        </code>
      ),
      pre: ({ children }) => (
        <pre className="bg-code-block-bg p-4 rounded-xl my-3 overflow-x-auto border border-code-block-border">
          {children}
        </pre>
      ),
    }}
  >
    {content}
  </ReactMarkdown>
);

export default MarkdownContent;