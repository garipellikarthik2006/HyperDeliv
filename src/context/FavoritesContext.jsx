import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "./AuthContext.jsx";
import { useToast } from "./ToastContext.jsx";
import { apiRequest } from "../lib/api.js";

const FavoritesContext = createContext(null);

const EMPTY = {
  ids: { dish: [], kitchen: [], print_shop: [] },
  dishes: [],
  kitchens: [],
  printShops: [],
};

export function FavoritesProvider({ children }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [data, setData] = useState(EMPTY);

  const refreshFavorites = useCallback(async () => {
    if (!user) {
      setData(EMPTY);
      return;
    }
    try {
      const res = await apiRequest("/discovery/favorites");
      setData({
        ids: res.ids || { dish: [], kitchen: [], print_shop: [] },
        dishes: res.dishes || [],
        kitchens: res.kitchens || [],
        printShops: res.printShops || [],
      });
    } catch {
      // silent
    }
  }, [user]);

  useEffect(() => {
    refreshFavorites();
  }, [refreshFavorites]);

  const isFavorited = useCallback(
    (entityType, entityId) => {
      const list = data.ids[entityType] || [];
      return list.includes(Number(entityId));
    },
    [data.ids]
  );

  const toggleFavorite = useCallback(
    async (entityType, entityId, label = "item") => {
      if (!user) {
        toast("Sign in to save items to your Wishlist.", "info");
        return false;
      }
      const id = Number(entityId);
      const currentlyFav = isFavorited(entityType, id);

      // Optimistic update
      setData((prev) => {
        const list = prev.ids[entityType] || [];
        const nextList = currentlyFav ? list.filter((x) => x !== id) : [...list, id];
        return { ...prev, ids: { ...prev.ids, [entityType]: nextList } };
      });

      try {
        const res = await apiRequest("/discovery/favorites/toggle", {
          method: "POST",
          body: JSON.stringify({ entityType, entityId: id }),
        });
        toast(res.favorited ? `Saved ${label} to Wishlist` : `Removed ${label} from Wishlist`, "info");
        refreshFavorites();
        return res.favorited;
      } catch (err) {
        toast(err.message, "error");
        refreshFavorites();
        return currentlyFav;
      }
    },
    [user, isFavorited, toast, refreshFavorites]
  );

  const totalFavorites =
    (data.ids.dish?.length || 0) +
    (data.ids.kitchen?.length || 0) +
    (data.ids.print_shop?.length || 0);

  return (
    <FavoritesContext.Provider
      value={{
        favorites: data,
        totalFavorites,
        isFavorited,
        toggleFavorite,
        refreshFavorites,
      }}
    >
      {children}
    </FavoritesContext.Provider>
  );
}

export function useFavorites() {
  const ctx = useContext(FavoritesContext);
  if (!ctx) throw new Error("useFavorites must be used inside FavoritesProvider");
  return ctx;
}
