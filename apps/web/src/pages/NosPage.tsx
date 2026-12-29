import { useRef, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { GoalsSection } from '../components/GoalsSection';
import { IdeasSection, type IdeasSubTab } from '../components/IdeasSection';
import { TimelineSection } from '../components/TimelineSection';

type NosTabKey = 'timeline' | 'ideias' | 'metas';

const NOS_TABS: readonly { key: NosTabKey; label: string }[] = [
  { key: 'timeline', label: 'Linha do Tempo' },
  { key: 'ideias', label: 'Ideias' },
  { key: 'metas', label: 'Metas' },
];

function resolveTabParam(raw: string | null): NosTabKey {
  if (raw === 'ideias' || raw === 'metas' || raw === 'timeline') {
    return raw;
  }
  return 'timeline';
}

export function NosPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTabParam(searchParams.get('tab'));
  const subParam = searchParams.get('sub');
  const tabRefs = useRef<Partial<Record<NosTabKey, HTMLButtonElement | null>>>(
    {},
  );

  function selectTab(nextTab: NosTabKey, focusButton = false) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', nextTab);
        if (nextTab !== 'ideias') {
          next.delete('sub');
        }
        return next;
      },
      { replace: true },
    );
    if (focusButton) {
      tabRefs.current[nextTab]?.focus();
    }
  }

  function handleSubChange(sub: IdeasSubTab) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', 'ideias');
        next.set('sub', sub);
        return next;
      },
      { replace: true },
    );
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let targetIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      targetIndex = (index + 1) % NOS_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      targetIndex = (index - 1 + NOS_TABS.length) % NOS_TABS.length;
    } else if (event.key === 'Home') {
      targetIndex = 0;
    } else if (event.key === 'End') {
      targetIndex = NOS_TABS.length - 1;
    }

    if (targetIndex === null) return;
    event.preventDefault();
    const targetTab = NOS_TABS[targetIndex];
    if (targetTab) {
      selectTab(targetTab.key, true);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <p className="m-0 text-[12px] font-medium tracking-[0.04em] text-[var(--nos-pink-text)] uppercase">
            Nosso espaço
          </p>
          <h1 className="font-display m-0 text-[28px] font-semibold leading-[1.15] tracking-[-0.02em] text-[var(--nos-ink-primary)]">
            Nós
          </h1>
        </div>

        <div
          role="tablist"
          aria-label="Seções de Nós"
          className="inline-flex w-full overflow-x-auto rounded-[14px] border border-[var(--nos-border-subtle)] bg-[var(--nos-surface)] p-1 sm:w-fit"
        >
          {NOS_TABS.map((tab, index) => {
            const isSelected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  tabRefs.current[tab.key] = el;
                }}
                id={`nos-tab-${tab.key}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`nos-panel-${tab.key}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => selectTab(tab.key)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={[
                  'min-h-[44px] flex-1 whitespace-nowrap rounded-[10px] px-2.5 text-[14px] font-medium transition-colors motion-reduce:transition-none sm:flex-none sm:px-3.5',
                  isSelected
                    ? 'bg-[var(--nos-elevated)] text-[var(--nos-pink-text)]'
                    : 'text-[var(--nos-ink-secondary)] hover:text-[var(--nos-ink-primary)]',
                ].join(' ')}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <div
        id={`nos-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`nos-tab-${activeTab}`}
        tabIndex={0}
        className="rounded-[12px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nos-pink)]"
      >
        {activeTab === 'timeline' ? (
          <TimelineSection />
        ) : activeTab === 'ideias' ? (
          <IdeasSection initialSub={subParam} onSubChange={handleSubChange} />
        ) : (
          <GoalsSection />
        )}
      </div>
    </div>
  );
}
