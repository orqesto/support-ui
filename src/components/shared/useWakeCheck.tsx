import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { openRecord, type OpenRecord } from '@/lib/wakeCheck';

type Question = { change: string; answer: (goOn: boolean) => void };

/** Registers the record on screen (lib/wakeCheck); render the returned dialog. */
export const useWakeCheck = ({ concerns, check }: Omit<OpenRecord, 'ask'>): ReactNode => {
  const [question, setQuestion] = useState<Question | null>(null);
  const questionRef = useRef<Question | null>(null);
  const latest = useRef({ concerns, check });
  latest.current = { concerns, check };

  const settle = useCallback((goOn: boolean) => {
    const asked = questionRef.current;
    questionRef.current = null;
    setQuestion(null);
    asked?.answer(goOn);
  }, []);

  useEffect(() => {
    const close = openRecord({
      concerns: (path, data) => latest.current.concerns(path, data),
      check: () => latest.current.check(),
      ask: (change) =>
        new Promise<boolean>((resolve) => {
          questionRef.current?.answer(false);
          const asked = { change, answer: resolve };
          questionRef.current = asked;
          setQuestion(asked);
        }),
    });
    return () => {
      close();
      questionRef.current?.answer(false);
      questionRef.current = null;
    };
  }, []);

  return question ? (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) settle(false);
      }}
      variant="warning"
      title="This changed while you were away"
      description={`${question.change} while you were away. Continue anyway?`}
      confirmText="Continue"
      onConfirm={() => settle(true)}
    />
  ) : null;
};
