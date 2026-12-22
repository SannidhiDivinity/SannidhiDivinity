// Shared success box (03b spec Part B §2 ResultBox): extracted from the 03a receive form with its markup unchanged.
// role="status", an h2 that can take focus (tabIndex -1), the body, an optional replayed line, then the action links.
// It never moves focus itself: the caller focuses `headingRef` after a success (03a ReceiveForm pattern).
import type { ReactNode, Ref } from 'react';

export type ResultBoxProps = {
  heading: string;
  children: ReactNode;
  replayedText?: string;
  actions: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
};

export function ResultBox({ heading, children, replayedText, actions, headingRef }: ResultBoxProps) {
  return (
    <div role="status" className="flex flex-col gap-3 rounded-card border-l-4 border-success bg-success-bg p-4">
      <h2 ref={headingRef} tabIndex={-1} className="font-serif text-h2 font-bold text-ink-900 focus:outline-none">
        {heading}
      </h2>
      {children}
      {replayedText ? <p>{replayedText}</p> : null}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">{actions}</div>
    </div>
  );
}
