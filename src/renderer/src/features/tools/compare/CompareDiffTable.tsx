import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Maximize2, WrapText } from "lucide-react";
import type { DiffRow } from "./compareDiff";

const DIFF_ROW_ESTIMATED_HEIGHT = 24;
const DIFF_ROW_OVERSCAN = 14;
const IS_MACOS =
  typeof navigator !== "undefined" &&
  navigator.platform.toLowerCase().includes("mac");
const WORD_WRAP_SHORTCUT = IS_MACOS ? "Option+Z" : "Alt+Z";

export function CompareDiffTable({
  rows,
  leftTitle,
  rightTitle,
  summary,
  ready,
  className = "",
  expanded,
  setExpanded,
  wordWrap,
  onToggleWordWrap,
}: {
  rows: DiffRow[];
  leftTitle: string;
  rightTitle: string;
  summary: string;
  ready: boolean;
  className?: string;
  expanded: boolean;
  setExpanded?: (expanded: boolean) => void;
  wordWrap: boolean;
  onToggleWordWrap: () => void;
}): JSX.Element {
  const [visibleRange, setVisibleRange] = useState({ first: 0, last: 0 });
  const scrollToRowRef = useRef<((index: number) => void) | null>(null);
  const changedIndexes = useMemo(
    () =>
      rows
        .map((row, index) => (row.kind === "equal" ? null : index))
        .filter((index): index is number => index !== null),
    [rows],
  );

  const wordWrapTooltip = `Word Wrap: ${wordWrap ? "On" : "Off"} (${WORD_WRAP_SHORTCUT})`;

  const handleJump = useCallback((index: number) => {
    scrollToRowRef.current?.(index);
  }, []);

  const handleVisibleRangeChange = useCallback(
    (first: number, last: number) => {
      setVisibleRange((current) =>
        current.first === first && current.last === last
          ? current
          : { first, last },
      );
    },
    [],
  );

  return (
    <div
      className={`compare-diff${wordWrap ? " word-wrap" : ""}${className ? ` ${className}` : ""}`}
      aria-label="Text comparison"
    >
      <div className="compare-result-titlebar">
        <div className="compare-result-title">
          <h2>Compare Results</h2>
          <span>{summary}</span>
        </div>
        <div className="compare-result-actions">
          <button
            className={`icon-button secondary${wordWrap ? " active" : ""}`}
            type="button"
            aria-label={wordWrapTooltip}
            aria-pressed={wordWrap}
            title={wordWrapTooltip}
            onClick={onToggleWordWrap}
          >
            <WrapText size={15} />
          </button>
          {!expanded && (
            <button
              className="icon-button secondary"
              type="button"
              aria-label="Expand comparison"
              title="Expand comparison"
              onClick={() => setExpanded?.(true)}
            >
              <Maximize2 size={15} />
            </button>
          )}
        </div>
      </div>
      <div className="compare-diff-header">
        <span>{leftTitle}</span>
        <span>{rightTitle}</span>
        <span aria-label="Change map" />
      </div>
      <div className="compare-diff-body">
        {!ready ? (
          <div className="compare-diff-scroll" />
        ) : rows.length === 0 ? (
          <div className="compare-diff-scroll">
            <div className="compare-empty-row">No differences detected.</div>
          </div>
        ) : wordWrap ? (
          <WrappedDiffBody
            rows={rows}
            scrollToRowRef={scrollToRowRef}
            onVisibleRangeChange={handleVisibleRangeChange}
          />
        ) : (
          <SplitDiffBody
            rows={rows}
            scrollToRowRef={scrollToRowRef}
            onVisibleRangeChange={handleVisibleRangeChange}
          />
        )}
        {ready && rows.length > 0 ? (
          <CompareChangeMap
            rowCount={rows.length}
            changedIndexes={changedIndexes}
            firstVisibleIndex={visibleRange.first}
            lastVisibleIndex={visibleRange.last}
            onJump={handleJump}
          />
        ) : (
          <div className="compare-change-map" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}

function WrappedDiffBody({
  rows,
  scrollToRowRef,
  onVisibleRangeChange,
}: {
  rows: DiffRow[];
  scrollToRowRef: React.MutableRefObject<((index: number) => void) | null>;
  onVisibleRangeChange: (first: number, last: number) => void;
}): JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => DIFF_ROW_ESTIMATED_HEIGHT,
    measureElement: (element) =>
      element.getBoundingClientRect().height || DIFF_ROW_ESTIMATED_HEIGHT,
    overscan: DIFF_ROW_OVERSCAN,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();
  const firstVisibleIndex = virtualRows[0]?.index ?? 0;
  const lastVisibleIndex =
    virtualRows[virtualRows.length - 1]?.index ?? firstVisibleIndex;

  useEffect(() => {
    scrollToRowRef.current = (index: number) => {
      rowVirtualizer.scrollToIndex(index, { align: "center" });
    };
  }, [rowVirtualizer, scrollToRowRef]);

  useEffect(() => {
    onVisibleRangeChange(firstVisibleIndex, lastVisibleIndex);
  }, [firstVisibleIndex, lastVisibleIndex, onVisibleRangeChange]);

  useEffect(() => {
    const scrollElement = scrollRef.current;
    if (!scrollElement || typeof ResizeObserver === "undefined") {
      return undefined;
    }

    let lastWidth = scrollElement.clientWidth;
    const observer = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? scrollElement.clientWidth;
      if (Math.abs(nextWidth - lastWidth) > 0.5) {
        lastWidth = nextWidth;
        rowVirtualizer.measure();
      }
    });
    observer.observe(scrollElement);
    return () => observer.disconnect();
  }, [rowVirtualizer]);

  return (
    <div className="compare-diff-scroll word-wrap" ref={scrollRef}>
      <div
        className="compare-diff-table word-wrap"
        style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
      >
        {virtualRows.map((virtualRow) => {
          const row = rows[virtualRow.index];
          return (
            <div
              className={`compare-diff-row ${row.kind}`}
              data-index={virtualRow.index}
              key={virtualRow.key}
              ref={rowVirtualizer.measureElement}
              style={{
                transform: `translateY(${virtualRow.start}px)`,
              }}
            >
              <DiffCell
                side="left"
                lineNumber={row.leftLineNumber}
                text={row.leftText}
                empty={row.kind === "added"}
              />
              <DiffCell
                side="right"
                lineNumber={row.rightLineNumber}
                text={row.rightText}
                empty={row.kind === "removed"}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SplitDiffBody({
  rows,
  scrollToRowRef,
  onVisibleRangeChange,
}: {
  rows: DiffRow[];
  scrollToRowRef: React.MutableRefObject<((index: number) => void) | null>;
  onVisibleRangeChange: (first: number, last: number) => void;
}): JSX.Element {
  const leftScrollRef = useRef<HTMLDivElement>(null);
  const rightScrollRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef(false);

  const maxLineChars = useMemo(() => {
    let max = 0;
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      const leftLen = row.leftText?.length ?? 0;
      const rightLen = row.rightText?.length ?? 0;
      if (leftLen > max) {
        max = leftLen;
      }
      if (rightLen > max) {
        max = rightLen;
      }
    }
    return max;
  }, [rows]);

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => rightScrollRef.current,
    estimateSize: () => DIFF_ROW_ESTIMATED_HEIGHT,
    overscan: DIFF_ROW_OVERSCAN,
  });

  const virtualRows = rowVirtualizer.getVirtualItems();
  const firstVisibleIndex = virtualRows[0]?.index ?? 0;
  const lastVisibleIndex =
    virtualRows[virtualRows.length - 1]?.index ?? firstVisibleIndex;

  useEffect(() => {
    scrollToRowRef.current = (index: number) => {
      rowVirtualizer.scrollToIndex(index, { align: "center" });
    };
  }, [rowVirtualizer, scrollToRowRef]);

  useEffect(() => {
    onVisibleRangeChange(firstVisibleIndex, lastVisibleIndex);
  }, [firstVisibleIndex, lastVisibleIndex, onVisibleRangeChange]);

  function syncScroll(
    source: HTMLDivElement | null,
    target: HTMLDivElement | null,
  ): void {
    if (!source || !target || syncingRef.current) {
      return;
    }

    syncingRef.current = true;
    try {
      if (Math.abs(target.scrollTop - source.scrollTop) > 0.5) {
        target.scrollTop = source.scrollTop;
      }
      const maxTargetScrollLeft = Math.max(
        0,
        target.scrollWidth - target.clientWidth,
      );
      const nextScrollLeft = Math.min(source.scrollLeft, maxTargetScrollLeft);
      if (Math.abs(target.scrollLeft - nextScrollLeft) > 0.5) {
        target.scrollLeft = nextScrollLeft;
      }
    } finally {
      syncingRef.current = false;
    }
  }

  const totalHeight = rowVirtualizer.getTotalSize();
  const trackMinWidth =
    maxLineChars > 0 ? `calc(${maxLineChars}ch + 76px)` : "100%";

  return (
    <div className="compare-diff-split">
      <div
        className="compare-diff-pane left"
        ref={leftScrollRef}
        onScroll={() => syncScroll(leftScrollRef.current, rightScrollRef.current)}
      >
        <div
          className="compare-diff-pane-track"
          style={{
            height: `${totalHeight}px`,
            minWidth: trackMinWidth,
          }}
        >
          {virtualRows.map((virtualRow) => {
            const row = rows[virtualRow.index];
            return (
              <div
                className={`compare-diff-pane-row ${row.kind}`}
                data-index={virtualRow.index}
                key={virtualRow.key}
                style={{
                  transform: `translateY(${virtualRow.start}px)`,
                  height: `${DIFF_ROW_ESTIMATED_HEIGHT}px`,
                }}
              >
                <DiffCell
                  side="left"
                  lineNumber={row.leftLineNumber}
                  text={row.leftText}
                  empty={row.kind === "added"}
                />
              </div>
            );
          })}
        </div>
      </div>

      <div
        className="compare-diff-pane right"
        ref={rightScrollRef}
        onScroll={() => syncScroll(rightScrollRef.current, leftScrollRef.current)}
      >
        <div
          className="compare-diff-pane-track"
          style={{
            height: `${totalHeight}px`,
            minWidth: trackMinWidth,
          }}
        >
          {virtualRows.map((virtualRow) => {
            const row = rows[virtualRow.index];
            return (
              <div
                className={`compare-diff-pane-row ${row.kind}`}
                data-index={virtualRow.index}
                key={virtualRow.key}
                style={{
                  transform: `translateY(${virtualRow.start}px)`,
                  height: `${DIFF_ROW_ESTIMATED_HEIGHT}px`,
                }}
              >
                <DiffCell
                  side="right"
                  lineNumber={row.rightLineNumber}
                  text={row.rightText}
                  empty={row.kind === "removed"}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function CompareChangeMap({
  rowCount,
  changedIndexes,
  firstVisibleIndex,
  lastVisibleIndex,
  onJump,
}: {
  rowCount: number;
  changedIndexes: number[];
  firstVisibleIndex: number;
  lastVisibleIndex: number;
  onJump: (index: number) => void;
}): JSX.Element {
  const mapRef = useRef<HTMLDivElement>(null);
  const visibleTop = rowCount <= 1 ? 0 : (firstVisibleIndex / rowCount) * 100;
  const visibleHeight = Math.max(
    4,
    ((lastVisibleIndex - firstVisibleIndex + 1) / rowCount) * 100,
  );

  function jumpFromPointer(clientY: number): void {
    const element = mapRef.current;
    if (!element) {
      return;
    }
    const rect = element.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    onJump(Math.round(ratio * Math.max(0, rowCount - 1)));
  }

  return (
    <div
      className="compare-change-map"
      ref={mapRef}
      aria-label="Changed line map"
      role="scrollbar"
      aria-valuemin={1}
      aria-valuemax={rowCount}
      aria-valuenow={Math.min(rowCount, firstVisibleIndex + 1)}
      onPointerDown={(event) => jumpFromPointer(event.clientY)}
    >
      <span
        className="compare-change-map-current"
        style={{
          top: `${visibleTop}%`,
          height: `${Math.min(100 - visibleTop, visibleHeight)}%`,
        }}
      />
      {changedIndexes.map((index) => (
        <button
          className="compare-change-marker"
          type="button"
          aria-label={`Jump to changed row ${index + 1}`}
          key={index}
          style={{ top: `${((index + 0.5) / rowCount) * 100}%` }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onJump(index)}
        />
      ))}
    </div>
  );
}

function DiffCell({
  side,
  lineNumber,
  text,
  empty,
}: {
  side: "left" | "right";
  lineNumber?: number;
  text?: string;
  empty: boolean;
}): JSX.Element {
  return (
    <div className={`compare-diff-cell ${side}${empty ? " empty" : ""}`}>
      <span className="compare-line-number">{lineNumber ?? ""}</span>
      <pre>{text ?? ""}</pre>
    </div>
  );
}
