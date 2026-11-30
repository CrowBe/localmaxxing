import { useRef, type KeyboardEvent } from "react";

export interface TabOption<T extends string> {
  id: T;
  label: string;
}

interface SegmentedTabsProps<T extends string> {
  ariaLabel: string;
  options: Array<TabOption<T>>;
  value: T;
  onChange: (value: T) => void;
}

export default function SegmentedTabs<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
}: SegmentedTabsProps<T>) {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectIndex = (idx: number) => {
    const opt = options[idx];
    if (!opt) return;
    onChange(opt.id);
    const el = btnRefs.current[idx];
    el?.focus();
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const currentIdx = options.findIndex((o) => o.id === value);
    if (currentIdx < 0) return;

    if (e.key === "ArrowRight") {
      e.preventDefault();
      selectIndex((currentIdx + 1) % options.length);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      selectIndex((currentIdx - 1 + options.length) % options.length);
    } else if (e.key === "Home") {
      e.preventDefault();
      selectIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      selectIndex(options.length - 1);
    }
  };

  return (
    <div
      className="lm-tablist"
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
    >
      {options.map((opt, idx) => {
        const selected = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className="lm-tab"
            onClick={() => selectIndex(idx)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
