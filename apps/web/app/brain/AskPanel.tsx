'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ask, SAMPLE_QUESTIONS, type AskAnswer } from '@income/core/brain/ask';
import type { BrainData } from '@/lib/brainData';
import { cardCls } from '@/components/ui';
import { Card, Muted, Faint, ListRow, linkCls } from './ui';
import type { BrainTab } from './BrainView';

// 💬 Ask — type a money question, get an answer computed from your own data.

export interface AskTurn { id: number; question: string; answer: AskAnswer }

const BRAIN_TABS: BrainTab[] = ['ask', 'insights', 'planners', 'tax'];

/** Phone routes look like '/(tabs)/budgets' or '/(tabs)/brain?tab=planners'. */
function webRoute(route: string): { tab: BrainTab } | { href: string } {
  const href = route.replace('/(tabs)', '') || '/';
  const m = /^\/brain\?tab=(\w+)/.exec(href);
  const tab = m ? BRAIN_TABS.find(t => t === m[1]) : undefined;
  return tab ? { tab } : { href };
}

const chipCls =
  'px-3 py-1.5 rounded-full border text-[13px] font-semibold text-gray-800 dark:text-gray-100 border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-800 hover:bg-indigo-50 hover:border-indigo-300 dark:hover:bg-indigo-500/15 dark:hover:border-indigo-400/40 transition-colors';

let nextId = 1;

export default function AskPanel({ data, thread, setThread, onOpenTab }: {
  data: BrainData;
  thread: AskTurn[];
  setThread: (fn: (prev: AskTurn[]) => AskTurn[]) => void;
  onOpenTab: (tab: BrainTab) => void;
}) {
  const [q, setQ] = useState('');

  function submit(question: string) {
    const text = question.trim();
    if (!text) return;
    const answer = ask(text, { ...data.askContext, now: new Date() });
    setThread(prev => [{ id: nextId++, question: text, answer }, ...prev].slice(0, 20));
    setQ('');
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    submit(q);
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onSubmit} className={`${cardCls} flex items-center gap-2 pl-4 pr-2 py-2`}>
        <input
          className="flex-1 bg-transparent py-1.5 text-[15px] text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none"
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="Ask about your money…"
          aria-label="Ask about your money"
          autoComplete="off"
          autoCorrect="off"
        />
        <button
          type="submit"
          disabled={!q.trim()}
          className="rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-2 text-sm font-extrabold text-white disabled:from-gray-300 disabled:to-gray-300 dark:disabled:from-gray-700 dark:disabled:to-gray-700"
        >
          Ask
        </button>
      </form>

      {thread.length === 0 && (
        <Card title="Try asking">
          <div className="flex flex-wrap gap-2">
            {SAMPLE_QUESTIONS.map(sq => (
              <button key={sq} type="button" onClick={() => submit(sq)} className={chipCls}>{sq}</button>
            ))}
          </div>
          <Faint>Answers come from your own transactions, budgets, loans and Safety Net, worked out in your browser. Nothing is sent to an AI.</Faint>
        </Card>
      )}

      {thread.map(turn => {
        const action = turn.answer.action;
        const target = action ? webRoute(action.route) : null;
        return (
          <div key={turn.id} className="space-y-2">
            <div className="flex justify-end">
              <p className="max-w-[85%] sm:max-w-[70%] rounded-2xl rounded-br-md bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2.5 text-sm font-semibold text-white">
                {turn.question}
              </p>
            </div>
            <Card>
              <p className="text-base font-extrabold leading-snug text-gray-900 dark:text-white">{turn.answer.title}</p>
              {turn.answer.lines.map((l, i) => <Muted key={i}>{l}</Muted>)}
              {turn.answer.items && turn.answer.items.length > 0 && (
                <div className="space-y-0.5">
                  {turn.answer.items.map((it, i) => <ListRow key={i} label={it.label} value={it.value} />)}
                </div>
              )}
              {action && target && ('tab' in target ? (
                <button type="button" onClick={() => onOpenTab(target.tab)} className={linkCls}>{action.label} →</button>
              ) : (
                <Link href={target.href} className={`${linkCls} inline-block`}>{action.label} →</Link>
              ))}
              {turn.answer.suggestions && (
                <div className="flex flex-wrap gap-2">
                  {turn.answer.suggestions.map(sq => (
                    <button key={sq} type="button" onClick={() => submit(sq)} className={chipCls}>{sq}</button>
                  ))}
                </div>
              )}
            </Card>
          </div>
        );
      })}

      {thread.length > 0 && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => setThread(() => [])}
            className="py-1.5 text-[13px] font-semibold text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
          >
            Clear conversation
          </button>
        </div>
      )}
    </div>
  );
}
