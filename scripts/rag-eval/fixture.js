/**
 * Synthetic corpus for the RAG evaluation harness.
 *
 * Committed as text rather than as a PDF so the labels stay reviewable and the
 * fixture stays license-clean, then written to a real PDF at run time. It is
 * deliberately awkward in the ways real technical PDFs are awkward: numbered
 * headings, code blocks that must not merge into prose, running heads and folios
 * that are page furniture rather than content, and answers phrased differently
 * from the question.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** One paragraph line of body text; the writer wraps nothing, so keep them short. */
const P = (text) => text;

export const FIXTURE_PAGES = [
  {
    runningHead: 'Modern C++ Notes  Page %p%',
    lines: [
      'Modern C++ Notes, Edition Three.',
      'These notes collect the language features that changed between C++11 and C++23.',
      'Each chapter is independent and can be read on its own.',
      'The code samples assume a compiler in C++20 mode unless stated otherwise.',
    ],
  },
  {
    runningHead: 'Chapter 1. Type Deduction  Page %p%',
    lines: [
      '1.1 Auto Type Deduction',
      'The auto keyword asks the compiler to derive the type of a variable from its initializer.',
      'When you write auto x = 42; the deduced type is int, not a reference and not a const qualifier.',
      'If the initializer is a reference, auto drops the reference: auto r = ref; gives a copy.',
      'Use auto& when the intent is to alias the original object instead of copying it.',
      'The deduction follows the same rules as a template argument passed by value.',
      '#include <vector>',
      'std::vector<int> values {1, 2, 3};',
      'for (auto value : values) { total += value; }',
      'A loop over auto copies each element; a loop over const auto& does not.',
    ],
  },
  {
    runningHead: 'Chapter 1. Type Deduction  Page %p%',
    lines: [
      '1.2 Decltype and Its Trailing Form',
      'decltype does not deduce like auto; it reports the type of the expression exactly as written.',
      'decltype((x)) yields a reference type, while decltype(x) yields the declared type of x itself.',
      'That difference surprises most readers: the parentheses make x an lvalue expression.',
      'The trailing form decltype(auto) is used for function return types and preserves value category.',
      'template <typename A, typename B> auto add(A a, B b) -> decltype(a + b) { return a + b; }',
      'Prefer decltype(auto) only when the returned reference must survive to the caller.',
    ],
  },
  {
    runningHead: 'Chapter 2. Compile Time Evaluation  Page %p%',
    lines: [
      '2.1 Constant Expressions',
      'A constant expression is one whose value the compiler can compute during translation.',
      'NULL is not the same as zero, and neither is the same as nullptr, because nullptr has its own type.',
      'A constexpr variable must be initialised by a constant expression and must be usable in one.',
      'A constexpr function may still be called at run time; the keyword permits, it never requires.',
      'constexpr int square(int n) { return n * n; }',
      'static_assert(square(6) == 36, "arithmetic must work at compile time");',
      'Because a constexpr function may be evaluated either way, it historically forbade statements that',
      'have no compile time meaning, which is why the allowed grammar grew with each standard.',
    ],
  },
  {
    runningHead: 'Chapter 2. Compile Time Evaluation  Page %p%',
    lines: [
      '2.2 Consteval and Immediate Functions',
      'consteval forces evaluation at compile time; a run time call to such a function is ill formed.',
      'The difference from constexpr is therefore obligation rather than permission.',
      'consteval int hash(std::string_view text) { /* returns a value fixed at translation time */ }',
      'An immediate function may call other immediate functions and constexpr ones.',
      'Use consteval when a wrong, run time call would be a silent performance bug rather than an error.',
    ],
  },
  {
    runningHead: 'Chapter 3. Objects and Lifetime  Page %p%',
    lines: [
      '3.1 Move Semantics',
      'std::move does not move anything; it casts an lvalue to an rvalue reference so overload resolution',
      'may select the moving constructor.',
      'The moved-from object stays valid but unspecified, so it may be destructed or reassigned safely.',
      'A class that owns a resource needs a move constructor that leaves the source in an empty state.',
      'void consume(Widget&& w) noexcept;',
      'consume(std::move(local));',
      'Rule of five: adding a destructor to a class that owns memory forces you to write copy and move',
      'operations for it as well, because the compiler cannot synthesise them correctly.',
    ],
  },
  {
    runningHead: 'Chapter 3. Objects and Lifetime  Page %p%',
    lines: [
      '3.2 Smart Pointers',
      'std::unique_ptr owns its object alone and cannot be copied, only moved.',
      'std::shared_ptr reference counts, and its control block is allocated by make_shared.',
      'A cycle of shared_ptr objects leaks, because the count never reaches zero; break one edge with weak_ptr.',
      'Never construct two owning pointers from the same raw pointer, even briefly.',
      'auto widget = std::make_unique<Widget>();',
      'Pass a unique_ptr by value when the callee takes ownership, and by reference to discuss one.',
    ],
  },
  {
    runningHead: 'Chapter 4. Interfaces  Page %p%',
    lines: [
      '4.1 Lambdas and Capture',
      'A lambda is an unnamed class with a function call operator, one member per captured entity.',
      'Capture by reference is cheap and dangerous: the closure may outlive the referent.',
      'Init capture, written auto x = compute(), lets a closure own a value that never existed outside it.',
      'auto flag = [v = std::move(payload)] { return v.ready(); };',
      'A capture-default of & combined with a member access can quietly capture this, which is the source',
      'of many dangling captures in callbacks registered on another thread.',
    ],
  },
  {
    runningHead: 'Chapter 4. Interfaces  Page %p%',
    lines: [
      '4.2 Concepts and Constraints',
      'A concept names a set of requirements that a template argument must satisfy.',
      'template <std::integral T> T gcd(T a, T b) { return b == 0 ? a : gcd(b, a % b); }',
      'The requires expression tests validity; the concept gives that test a name and a diagnostic.',
      'Constrained templates produce readable errors because the failure is stated as a missing concept',
      'rather than as a substitution failure deep inside an instantiation.',
      'A requires clause may appear after template, in the return type position, or as a placeholder.',
    ],
  },
  {
    runningHead: 'Chapter 5. Reporting  Page %p%',
    lines: [
      '5.1 Error Reporting Choices',
      'Exceptions unwind, so a destructor on the stack must be noexcept-safe to be useful.',
      'std::optional expresses a value that may simply be absent, with no error to carry.',
      'std::expected pairs a value with an error type and is checked by the caller at every use.',
      'A function that cannot fail should not return an error code it never sets.',
      'Keep the error path in the type system, where the compiler can enforce it, rather than in a comment.',
    ],
  },
];

/**
 * Answers the corpus genuinely contains, with the page that holds them.
 * `expect` is the 1-based page a correct retrieval must surface.
 */
export const FIXTURE_LABELS = [
  { id: 'auto-copy', query: 'What type does auto deduce from an integer initializer?', expect: 2 },
  { id: 'auto-ref', query: 'How do I stop a range for loop from copying every element?', expect: 2 },
  { id: 'decltype-paren', query: 'Why does decltype of a parenthesised variable give a reference?', expect: 3 },
  { id: 'decltype-auto', query: 'Which deduction form preserves the value category of a return expression?', expect: 3 },
  { id: 'constexpr-def', query: 'What is a constant expression?', expect: 4 },
  { id: 'constexpr-permit', query: 'Does constexpr force a function to run at compile time?', expect: 4 },
  { id: 'nullptr', query: 'Is NULL the same thing as nullptr?', expect: 4 },
  { id: 'consteval', query: 'How do I make a function that only exists at compile time?', expect: 5 },
  { id: 'move-noop', query: 'Does std::move actually move the object?', expect: 6 },
  { id: 'moved-from', query: 'What state is an object left in after it has been moved from?', expect: 6 },
  { id: 'shared-cycle', query: 'When does a shared_ptr cycle leak memory?', expect: 7 },
  { id: 'weak-ptr', query: 'Which pointer breaks an ownership cycle?', expect: 7 },
  { id: 'lambda-init-capture', query: 'How can a lambda own a value created only for it?', expect: 8 },
  { id: 'concepts-error', query: 'Why do concepts make template errors easier to read?', expect: 9 },
  { id: 'expected', query: 'What type carries a value together with an error?', expect: 10 },
];

/**
 * Write the fixture as a real PDF, using only a Type1 font so the text layer is
 * one pdf.js can read. Running heads are inserted as their own line, the way a
 * book generator emits them, so furniture detection has something to find.
 */
export function writeFixturePdf(path) {
  mkdirSync(dirname(path), { recursive: true });
  const n = FIXTURE_PAGES.length;
  const ids = { font: 1, pages: 2, firstPage: 3, contentsStart: 3 + n, catalog: 3 + 2 * n };
  const bodies = [];

  bodies.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  bodies.push(
    `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${ids.firstPage + i} 0 R`).join(' ')}] /Count ${n} >>`
  );
  for (let i = 0; i < n; i++) {
    bodies.push(
      `<< /Type /Page /Parent ${ids.pages} 0 R /Resources << /Font << /F1 ${ids.font} 0 R >> >> ` +
        `/MediaBox [0 0 612 792] /Contents ${ids.contentsStart + i} 0 R >>`
    );
  }

  FIXTURE_PAGES.forEach((page, i) => {
    const pageNum = i + 1;
    let stream = `BT /F1 9 Tf 36 760 Td (${escapePdf(page.runningHead.replace('%p%', String(pageNum)))}) Tj ET\n`;
    let y = 720;
    for (const line of page.lines.map((l) => P(l))) {
      stream += `BT /F1 11 Tf 72 ${y} Td (${escapePdf(line)}) Tj ET\n`;
      y -= 20;
    }
    bodies.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  });

  bodies.push(`<< /Type /Catalog /Pages ${ids.pages} 0 R >>`);

  let out = '%PDF-1.4\n';
  const offsets = [];
  bodies.forEach((b, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${b}\nendobj\n`;
  });
  const xrefAt = out.length;
  out += `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += String(offset).padStart(10, '0') + ' 00000 n \n';
  out += `trailer\n<< /Size ${bodies.length + 1} /Root ${ids.catalog} 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;

  writeFileSync(path, out, 'binary');
  return path;
}

function escapePdf(text) {
  // WinAnsi cannot represent curly quotes or dashes; substitute rather than drop.
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/([()\\])/g, '\\$1');
}
