/** A few example phrases (collapsed) so a first-time user or evaluator can see what the app does. */
const EXAMPLES: { say: string; does: string }[] = [
  { say: 'sleep me', does: '→ “I want to sleep.”' },
  { say: 'thanni venum please', does: 'Tamil + English → water' },
  { say: 'coffee me', does: '→ a polite request' },
  { say: 'நான் தூங்கு இப்போ', does: '→ “நான் இப்போ தூங்கணும்.”' },
  { say: 'मैं सो अभी', does: '→ “मुझे अभी सोना है।”' },
  { say: 'எனக்கு தலை வலிக்குது', does: '→ a quick health check' },
];

export function TrySaying() {
  return (
    <details className="w-full rounded-2xl bg-panel px-4 py-2 text-[20px]">
      <summary className="min-h-12 cursor-pointer py-2 text-center font-semibold opacity-85">💡 Try saying…</summary>
      <ul className="flex flex-col gap-2 pb-2">
        {EXAMPLES.map((e) => (
          <li key={e.say} className="flex flex-wrap items-baseline justify-between gap-x-3 [overflow-wrap:break-word]">
            <span className="font-bold">“{e.say}”</span>
            <span className="text-[17px] opacity-70">{e.does}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
