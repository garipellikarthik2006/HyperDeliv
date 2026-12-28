import { createContext, useContext, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Scale, X } from "lucide-react";

const STORAGE_KEY = "hyperdeliv_compare_ids";
const CompareContext = createContext({
  compareItems: [],
  toggleCompare: () => {},
  isCompared: () => false,
  clearCompare: () => {},
});

export function CompareProvider({ children }) {
  const [compareItems, setCompareItems] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.slice(0, 4) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(compareItems));
    } catch {}
  }, [compareItems]);

  const toggleCompare = (item) => {
    if (!item?.id) return { added: false, full: false };
    let result = { added: false, full: false };
    setCompareItems((prev) => {
      if (prev.some((p) => Number(p.id) === Number(item.id))) {
        result = { added: false, full: false };
        return prev.filter((p) => Number(p.id) !== Number(item.id));
      }
      if (prev.length >= 4) {
        result = { added: false, full: true };
        return prev;
      }
      result = { added: true, full: false };
      return [...prev, { id: item.id, name: item.name, price: Number(item.price || 0) }];
    });
    return result;
  };

  const isCompared = (id) => compareItems.some((p) => Number(p.id) === Number(id));
  const clearCompare = () => setCompareItems([]);

  return (
    <CompareContext.Provider value={{ compareItems, toggleCompare, isCompared, clearCompare }}>
      {children}
      {compareItems.length > 0 && (
        <div
          style={{
            position: "fixed",
            left: "50%",
            transform: "translateX(-50%)",
            bottom: "5.2rem",
            zIndex: 105,
            background: "#0b1220",
            color: "#fff",
            padding: "0.55rem 0.9rem",
            borderRadius: 999,
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            boxShadow: "0 12px 28px rgba(11,18,32,0.34)",
            maxWidth: "calc(100vw - 2rem)",
          }}
        >
          <span className="row text-xs font-bold" style={{ gap: "0.35rem", whiteSpace: "nowrap" }}>
            <Scale size={14} style={{ color: "#ff9b74" }} /> {compareItems.length}/4 selected
          </span>
          <Link to="/compare" className="btn btn-primary btn-sm" style={{ padding: "0.3rem 0.8rem", fontSize: "0.76rem" }}>
            Compare Now
          </Link>
          <button
            type="button"
            onClick={clearCompare}
            aria-label="Clear compare list"
            style={{ background: "transparent", border: "none", color: "#94a3b8", cursor: "pointer", display: "grid", placeItems: "center" }}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </CompareContext.Provider>
  );
}

export function useCompare() {
  return useContext(CompareContext);
}
