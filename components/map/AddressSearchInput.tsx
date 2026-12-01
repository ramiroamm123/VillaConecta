"use client";

import { useEffect, useRef, useState } from "react";
import type { GeocodeResult } from "@/app/api/geocode/route";
import { SearchSvgIcon } from "@/components/icons/VillaIcons";

interface AddressSearchInputProps {
  id: string;
  placeholder: string;
  value: string;
  onChangeValue: (val: string) => void;
  onSelectPlace: (place: GeocodeResult) => void;
}

export function AddressSearchInput({
  id,
  placeholder,
  value,
  onChangeValue,
  onSelectPlace,
}: AddressSearchInputProps) {
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const skipNextDebounceRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const runSearch = async (queryText: string, autoPickSingle: boolean) => {
    const clean = queryText.trim();
    if (clean.length < 3) {
      setResults([]);
      setStatusMessage(
        autoPickSingle ? "Escribe al menos 3 caracteres para buscar." : null
      );
      setDropdownOpen(false);
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setResults([]);
      setDropdownOpen(false);
      setStatusMessage(
        "Sin conexión para buscar direcciones. Puedes seleccionar el punto directamente en el mapa."
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setSearching(true);
    setStatusMessage(null);

    try {
      const res = await fetch(
        `/api/geocode?q=${encodeURIComponent(clean)}`,
        { signal: controller.signal }
      );

      if (!res.ok) {
        throw new Error("Geocode error");
      }

      const data = (await res.json()) as { results?: GeocodeResult[] };
      const list = Array.isArray(data.results) ? data.results : [];

      if (list.length === 0) {
        setResults([]);
        setDropdownOpen(false);
        setStatusMessage(
          "No encontramos esa dirección en el sector. Puedes elegir el punto directamente en el mapa."
        );
        return;
      }

      if (autoPickSingle && list.length === 1) {
        skipNextDebounceRef.current = true;
        onChangeValue(list[0].shortLabel);
        onSelectPlace(list[0]);
        setResults([]);
        setDropdownOpen(false);
        setStatusMessage(null);
        return;
      }

      setResults(list);
      setDropdownOpen(true);
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setResults([]);
      setDropdownOpen(false);
      setStatusMessage(
        "No se pudo consultar la dirección ahora. Puedes marcar el punto directamente en el mapa."
      );
    } finally {
      setSearching(false);
    }
  };

  // Debounced autocomplete when user types
  useEffect(() => {
    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      return;
    }

    const clean = value.trim();
    if (clean.length < 4) {
      return;
    }

    const timer = window.setTimeout(() => {
      void runSearch(clean, false);
    }, 550);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const handleManualSearch = () => {
    void runSearch(value, true);
  };

  const handleChoose = (place: GeocodeResult) => {
    skipNextDebounceRef.current = true;
    onChangeValue(place.shortLabel);
    onSelectPlace(place);
    setResults([]);
    setDropdownOpen(false);
    setStatusMessage(null);
  };

  return (
    <div className="relative space-y-1">
      <div className="flex items-center gap-1">
        <input
          id={id}
          type="text"
          value={value}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChangeValue(nextVal);
            setStatusMessage(null);
            if (nextVal.trim().length < 4) {
              setResults([]);
              setDropdownOpen(false);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleManualSearch();
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className="flex-1 min-w-0 rounded-lg bg-white border border-slate-300 px-2 py-1.5 text-[11px] text-[#0B1C38] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#18A878]"
        />
        <button
          type="button"
          onClick={handleManualSearch}
          disabled={searching}
          aria-label="Buscar dirección"
          title="Buscar dirección"
          className="shrink-0 w-7 h-7 rounded-lg bg-[#0B1C38] hover:bg-[#142e59] disabled:opacity-50 text-white text-[11px] font-bold flex items-center justify-center transition cursor-pointer"
        >
          {searching ? "…" : <SearchSvgIcon className="w-3.5 h-3.5" />}
        </button>
      </div>

      {dropdownOpen && results.length > 0 && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-full mt-1 z-30 max-h-44 overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-lg divide-y divide-slate-100"
        >
          {results.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => handleChoose(item)}
                className="w-full text-left px-2.5 py-2 hover:bg-slate-50 transition cursor-pointer space-y-0.5"
              >
                <div className="text-[11px] font-bold text-[#0B1C38] leading-snug">
                  {item.shortLabel}
                </div>
                <div className="flex items-center justify-between gap-1 text-[9px]">
                  <span className="font-mono text-slate-400">
                    {item.lat.toFixed(4)}, {item.lng.toFixed(4)}
                  </span>
                  {item.insidePerimeter ? (
                    <span className="font-bold text-[#12855F]">
                      ✓ Villa Carolina
                    </span>
                  ) : (
                    <span className="font-bold text-amber-700">
                      Fuera del perímetro
                    </span>
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      {statusMessage && (
        <p className="text-[10px] leading-snug text-amber-900 font-medium">
          {statusMessage}
        </p>
      )}
    </div>
  );
}
