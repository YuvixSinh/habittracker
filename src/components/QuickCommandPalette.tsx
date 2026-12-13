import { Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type QuickCommand = {
  id: string;
  title: string;
  keywords?: string[];
  onSelect: () => void;
};

export function QuickCommandPalette({
  commands,
  onClose,
}: {
  commands: QuickCommand[];
  onClose: () => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = `quick-command-list-${useId().replace(/:/g, "")}`;

  const filteredCommands = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    if (!normalizedQuery) return commands;
    return commands.filter((command) => {
      const searchText = [command.title, ...(command.keywords ?? [])].join(" ").toLocaleLowerCase();
      return searchText.includes(normalizedQuery);
    });
  }, [commands, query]);
  const selectedIndex =
    filteredCommands.length > 0 ? Math.min(activeIndex, filteredCommands.length - 1) : -1;
  const optionId = (commandId: string) => `${listId}-option-${encodeURIComponent(commandId)}`;

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    searchRef.current?.focus();
    return () => previousFocusRef.current?.focus();
  }, []);

  function selectCommand(command: QuickCommand) {
    try {
      command.onSelect();
    } finally {
      onClose();
    }
  }

  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && filteredCommands.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % filteredCommands.length);
    } else if (event.key === "ArrowUp" && filteredCommands.length > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + filteredCommands.length) % filteredCommands.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const command = filteredCommands[selectedIndex];
      if (command) selectCommand(command);
    }
  }

  function handleDialogKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;

    const first = searchRef.current;
    const last = closeRef.current;
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const activeCommand = filteredCommands[selectedIndex];

  return (
    <div className="command-palette-backdrop">
      <button
        className="command-palette-dismiss"
        type="button"
        tabIndex={-1}
        aria-label="Close quick actions"
        onClick={onClose}
      />
      <section
        className="command-palette"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${listId}-title`}
        onKeyDown={handleDialogKeyDown}
      >
        <header className="command-palette-header">
          <div>
            <p className="eyebrow">QUICK ACTIONS</p>
            <h2 id={`${listId}-title`}>What would you like to do?</h2>
          </div>
          <button ref={closeRef} type="button" aria-label="Close command palette" onClick={onClose}>
            <X aria-hidden="true" size={18} />
          </button>
        </header>

        <label className="command-palette-search">
          <Search aria-hidden="true" size={17} />
          <input
            ref={searchRef}
            type="search"
            role="combobox"
            aria-label="Search actions"
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-expanded={filteredCommands.length > 0}
            aria-controls={filteredCommands.length > 0 ? listId : undefined}
            aria-activedescendant={activeCommand ? optionId(activeCommand.id) : undefined}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search pages and actions…"
          />
        </label>

        {filteredCommands.length > 0 ? (
          <div
            className="command-palette-results command-palette-group"
            id={listId}
            role="listbox"
            aria-label="Available actions"
          >
            {filteredCommands.map((command, index) => (
              <div
                id={optionId(command.id)}
                className={`command-palette-item${index === selectedIndex ? " is-active" : ""}`}
                key={command.id}
                role="option"
                aria-label={command.title}
                tabIndex={-1}
                aria-selected={index === selectedIndex}
                style={{ animationDelay: `${Math.min(index, 6) * 24}ms` }}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActiveIndex(index)}
                onClick={() => selectCommand(command)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    selectCommand(command);
                  }
                }}
              >
                <span>{command.title}</span>
                {index === selectedIndex && <kbd>Enter</kbd>}
              </div>
            ))}
          </div>
        ) : (
          <p className="command-palette-empty" role="status">
            {commands.length === 0
              ? "No quick actions are available yet."
              : `No actions found for “${query.trim()}”.`}
          </p>
        )}

        <footer className="command-palette-footer" aria-label="Keyboard shortcuts">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> Navigate
          </span>
          <span>
            <kbd>Enter</kbd> Select
          </span>
          <span>
            <kbd>Esc</kbd> Close
          </span>
        </footer>
      </section>
    </div>
  );
}
