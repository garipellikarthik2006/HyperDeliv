import { apiRequest } from "./api.js";

const RAZORPAY_SCRIPT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
let scriptPromise = null;

export function loadRazorpayScript() {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Razorpay Checkout is only available in the browser"));
  }
  if (window.Razorpay) {
    return Promise.resolve(true);
  }
  if (scriptPromise) {
    return scriptPromise;
  }

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${RAZORPAY_SCRIPT_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(true), { once: true });
      existing.addEventListener(
        "error",
        () => {
          scriptPromise = null;
          reject(new Error("Failed to load Razorpay Checkout. Check your internet connection."));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement("script");
    script.src = RAZORPAY_SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Failed to load Razorpay Checkout. Check your internet connection or ad blocker."));
    };
    document.body.appendChild(script);
  });

  return scriptPromise;
}

export async function getPaymentConfig() {
  return apiRequest("/payments/config");
}

/**
 * Initiates a Razorpay Checkout session for an existing HyperDeliv order.
 * Resolves to:
 *   { status: "paid", paymentRef, amount }
 *   { status: "dismissed" }
 * Rejects on configuration error, script load error, or signature verification error.
 */
export async function payOrderWithRazorpay({ orderCode, method = "upi", onFailed }) {
  const orderData = await apiRequest("/payments/create-order", {
    method: "POST",
    body: JSON.stringify({ orderCode, method }),
  });

  await loadRazorpayScript();

  if (!window.Razorpay) {
    throw new Error("Razorpay Checkout failed to initialize.");
  }

  return new Promise((resolve, reject) => {
    let settled = false;

    const options = {
      key: orderData.keyId,
      amount: orderData.amount,
      currency: orderData.currency,
      name: "HyperDeliv",
      description: orderData.description,
      order_id: orderData.razorpayOrderId,
      prefill: orderData.prefill,
      notes: {
        order_code: orderData.orderCode,
      },
      theme: {
        color: "#fc5d1e",
      },
      handler: async (response) => {
        if (settled) return;
        settled = true;
        try {
          const verified = await apiRequest("/payments/verify", {
            method: "POST",
            body: JSON.stringify({
              orderCode: orderData.orderCode,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              method,
            }),
          });
          resolve({
            status: "paid",
            paymentRef: verified.paymentRef,
            amount: verified.amount,
          });
        } catch (err) {
          reject(err);
        }
      },
      modal: {
        ondismiss: () => {
          if (settled) return;
          settled = true;
          resolve({ status: "dismissed" });
        },
        escape: true,
        confirm_close: true,
      },
    };

    const rzp = new window.Razorpay(options);

    rzp.on("payment.failed", (failure) => {
      const reason =
        failure?.error?.description ||
        failure?.error?.reason ||
        "Payment attempt failed";
      apiRequest("/payments/failed", {
        method: "POST",
        body: JSON.stringify({
          orderCode: orderData.orderCode,
          razorpay_order_id: orderData.razorpayOrderId,
          reason,
        }),
      }).catch(() => {});
      if (typeof onFailed === "function") {
        onFailed(reason);
      }
    });

    rzp.open();
  });
}
