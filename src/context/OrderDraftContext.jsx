import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

const STORAGE_KEY = "hyperdeliv_order_draft";

const INITIAL_OFFERS = {
  couponCode: "",
  redeemPoints: 0,
  tipAmount: 0,
  isGift: false,
  giftMessage: "",
  deliveryPreferences: [],
};

const INITIAL_DRAFT = {
  serviceType: null,
  food: {
    kitchen: null,
    kitchens: {},
    cart: {},
  },
  courier: {
    pickupLocation: "",
    pickupCoords: null,
    dropLocation: "",
    dropCoords: null,
    recipientName: "",
    recipientPhone: "",
    parcelSize: "small",
    category: "Documents",
    weightKg: "1",
    fragile: false,
  },
  print: {
    shop: null,
    upload: null,
    pages: 5,
    copies: 1,
    printType: "bw",
    doubleSided: false,
    binding: false,
  },
  delivery: {
    dropLocation: "",
    dropCoords: null,
    scheduledFor: "",
    specialInstructions: "",
  },
  offers: INITIAL_OFFERS,
  paymentMethod: "upi",
};

function makeCartKey(vendorId, itemId, variantName = "", addonNames = []) {
  const v = String(variantName || "").trim();
  const a = Array.isArray(addonNames) ? [...addonNames].map(String).sort().join("|") : "";
  return `${vendorId || 0}::${itemId}::${v}::${a}`;
}

function loadDraft() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_DRAFT;
    const parsed = JSON.parse(raw);
    return {
      ...INITIAL_DRAFT,
      ...parsed,
      food: { ...INITIAL_DRAFT.food, ...(parsed.food || {}), kitchens: parsed.food?.kitchens || {} },
      courier: { ...INITIAL_DRAFT.courier, ...(parsed.courier || {}) },
      print: { ...INITIAL_DRAFT.print, ...(parsed.print || {}) },
      delivery: { ...INITIAL_DRAFT.delivery, ...(parsed.delivery || {}) },
      offers: { ...INITIAL_OFFERS, ...(parsed.offers || {}) },
    };
  } catch {
    return INITIAL_DRAFT;
  }
}

const OrderDraftContext = createContext(null);

export function OrderDraftProvider({ children }) {
  const [draft, setDraft] = useState(loadDraft);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage quota errors
    }
  }, [draft]);

  const selectFoodKitchen = useCallback((kitchen) => {
    setDraft((prev) => ({
      ...prev,
      serviceType: "food",
      food: {
        ...prev.food,
        kitchen,
        kitchens: { ...(prev.food.kitchens || {}), [kitchen.id]: kitchen },
      },
    }));
  }, []);

  // Multi-vendor safe: never wipes items from another kitchen!
  const adjustFoodQty = useCallback((item, delta, kitchen = null, cartKeyOverride = null) => {
    setDraft((prev) => {
      const targetKitchen = kitchen || prev.food.kitchens?.[item.vendorId] || prev.food.kitchen;
      const vendorId = targetKitchen?.id || item.vendorId || 0;
      const key = cartKeyOverride || makeCartKey(vendorId, item.id, item.variantName, item.addonNames);
      const existing = prev.food.cart[key];
      const current = existing?.qty || 0;
      const next = current + delta;
      const updatedCart = { ...prev.food.cart };

      if (next <= 0) {
        delete updatedCart[key];
      } else {
        updatedCart[key] = {
          ...(existing || {
            item,
            vendorId,
            kitchenName: targetKitchen?.name || item.kitchenName || "Local Kitchen",
            variantName: item.variantName || "",
            addonNames: item.addonNames || [],
          }),
          cartKey: key,
          vendorId,
          kitchenName: targetKitchen?.name || existing?.kitchenName || item.kitchenName || "Local Kitchen",
          item: existing?.item || item,
          qty: Math.min(25, next),
        };
      }

      const nextKitchens = { ...(prev.food.kitchens || {}) };
      if (targetKitchen?.id) nextKitchens[targetKitchen.id] = targetKitchen;

      return {
        ...prev,
        serviceType: "food",
        food: {
          kitchen: targetKitchen || prev.food.kitchen,
          kitchens: nextKitchens,
          cart: updatedCart,
        },
      };
    });
  }, []);

  const addConfiguredDish = useCallback((dish, kitchen, { variant = null, addons = [], qty = 1 } = {}) => {
    const addonList = Array.isArray(addons) ? addons : [];
    const addonNames = addonList.map((a) => a.name);
    const variantName = variant?.name || "";
    const vendorId = kitchen?.id || dish.vendorId || 0;
    const unitPrice = Number(
      (
        Number(dish.price || 0) +
        Number(variant?.priceDelta || 0) +
        addonList.reduce((sum, a) => sum + Number(a.price || 0), 0)
      ).toFixed(2)
    );
    const cartKey = makeCartKey(vendorId, dish.id, variantName, addonNames);
    const customLabel = [variantName, ...addonNames].filter(Boolean).join(", ");

    setDraft((prev) => {
      const existingQty = prev.food.cart[cartKey]?.qty || 0;
      const nextKitchens = { ...(prev.food.kitchens || {}) };
      if (kitchen?.id) nextKitchens[kitchen.id] = kitchen;

      return {
        ...prev,
        serviceType: "food",
        food: {
          kitchen: kitchen || prev.food.kitchen,
          kitchens: nextKitchens,
          cart: {
            ...prev.food.cart,
            [cartKey]: {
              cartKey,
              vendorId,
              kitchenName: kitchen?.name || dish.kitchenName || "Local Kitchen",
              item: {
                ...dish,
                price: unitPrice,
                basePrice: Number(dish.price || 0),
                displayName: customLabel ? `${dish.name} (${customLabel})` : dish.name,
                variantName,
                addonNames,
              },
              variantName,
              addonNames,
              qty: Math.min(25, existingQty + Math.max(1, qty)),
            },
          },
        },
      };
    });
  }, []);

  const hydrateReorderFood = useCallback((kitchen, items) => {
    setDraft((prev) => {
      const updatedCart = { ...prev.food.cart };
      for (const entry of items || []) {
        const dish = entry.dish;
        const addonList = Array.isArray(entry.addons) ? entry.addons : [];
        const addonNames = addonList.map((a) => a.name);
        const variantName = entry.variant?.name || "";
        const unitPrice = Number(
          (
            Number(dish.price || 0) +
            Number(entry.variant?.priceDelta || 0) +
            addonList.reduce((sum, a) => sum + Number(a.price || 0), 0)
          ).toFixed(2)
        );
        const cartKey = makeCartKey(kitchen.id, dish.id, variantName, addonNames);
        const customLabel = [variantName, ...addonNames].filter(Boolean).join(", ");
        updatedCart[cartKey] = {
          cartKey,
          vendorId: kitchen.id,
          kitchenName: kitchen.name,
          item: {
            ...dish,
            price: unitPrice,
            basePrice: Number(dish.price || 0),
            displayName: customLabel ? `${dish.name} (${customLabel})` : dish.name,
            variantName,
            addonNames,
          },
          variantName,
          addonNames,
          qty: Math.min(25, (updatedCart[cartKey]?.qty || 0) + Number(entry.qty || 1)),
        };
      }
      return {
        ...prev,
        serviceType: "food",
        food: {
          kitchen,
          kitchens: { ...(prev.food.kitchens || {}), [kitchen.id]: kitchen },
          cart: updatedCart,
        },
      };
    });
  }, []);

  const getItemQty = useCallback(
    (itemId, kitchenId = null) => {
      return Object.values(draft.food.cart).reduce((sum, entry) => {
        if (kitchenId && Number(entry.vendorId || entry.item?.vendorId) !== Number(kitchenId)) return sum;
        return Number(entry.item?.id) === Number(itemId) ? sum + entry.qty : sum;
      }, 0);
    },
    [draft.food.cart]
  );

  const clearFoodCart = useCallback(() => {
    setDraft((prev) => ({
      ...prev,
      food: { ...prev.food, cart: {} },
    }));
  }, []);

  const updateCourier = useCallback((patch) => {
    setDraft((prev) => ({
      ...prev,
      serviceType: "courier",
      courier: { ...prev.courier, ...patch },
    }));
  }, []);

  const clearCourierDraft = useCallback(() => {
    setDraft((prev) => ({ ...prev, courier: INITIAL_DRAFT.courier }));
  }, []);

  const updatePrint = useCallback((patch) => {
    setDraft((prev) => ({
      ...prev,
      serviceType: "print",
      print: { ...prev.print, ...patch },
    }));
  }, []);

  const clearPrintDraft = useCallback(() => {
    setDraft((prev) => ({ ...prev, print: INITIAL_DRAFT.print }));
  }, []);

  const updateDelivery = useCallback((patch) => {
    setDraft((prev) => ({
      ...prev,
      delivery: { ...prev.delivery, ...patch },
    }));
  }, []);

  const updateOffers = useCallback((patch) => {
    setDraft((prev) => ({
      ...prev,
      offers: { ...(prev.offers || INITIAL_OFFERS), ...patch },
    }));
  }, []);

  const setPaymentMethod = useCallback((paymentMethod) => {
    setDraft((prev) => ({ ...prev, paymentMethod }));
  }, []);

  const setServiceType = useCallback((serviceType) => {
    setDraft((prev) => ({ ...prev, serviceType }));
  }, []);

  const resetDraft = useCallback(() => {
    setDraft(INITIAL_DRAFT);
    sessionStorage.removeItem(STORAGE_KEY);
  }, []);

  const foodGroups = useMemo(() => {
    const byVendor = new Map();
    for (const entry of Object.values(draft.food.cart)) {
      const vid = Number(entry.vendorId || entry.item?.vendorId || draft.food.kitchen?.id || 0);
      if (!byVendor.has(vid)) {
        const k = draft.food.kitchens?.[vid] || (draft.food.kitchen?.id === vid ? draft.food.kitchen : null);
        byVendor.set(vid, {
          vendorId: vid,
          kitchen: k || { id: vid, name: entry.kitchenName || "Local Kitchen" },
          entries: [],
        });
      }
      byVendor.get(vid).entries.push(entry);
    }
    return Array.from(byVendor.values());
  }, [draft.food.cart, draft.food.kitchen, draft.food.kitchens]);

  const foodItemCount = Object.values(draft.food.cart).reduce((sum, entry) => sum + entry.qty, 0);
  const foodSubtotal = Number(
    Object.values(draft.food.cart)
      .reduce((sum, entry) => sum + Number(entry.item.price) * entry.qty, 0)
      .toFixed(2)
  );
  const hasPrintJob = Boolean(draft.print.shop && draft.print.upload);
  const hasCourierJob = Boolean(draft.courier.pickupLocation && draft.courier.dropLocation);
  const totalCartCount = foodItemCount + (hasPrintJob ? 1 : 0) + (hasCourierJob ? 1 : 0);

  return (
    <OrderDraftContext.Provider
      value={{
        draft,
        foodGroups,
        foodItemCount,
        foodSubtotal,
        hasPrintJob,
        hasCourierJob,
        totalCartCount,
        selectFoodKitchen,
        adjustFoodQty,
        addConfiguredDish,
        hydrateReorderFood,
        getItemQty,
        clearFoodCart,
        updateCourier,
        clearCourierDraft,
        updatePrint,
        clearPrintDraft,
        updateDelivery,
        updateOffers,
        setPaymentMethod,
        setServiceType,
        resetDraft,
      }}
    >
      {children}
    </OrderDraftContext.Provider>
  );
}

export function useOrderDraft() {
  const ctx = useContext(OrderDraftContext);
  if (!ctx) throw new Error("useOrderDraft must be used inside OrderDraftProvider");
  return ctx;
}
