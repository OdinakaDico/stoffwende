(() => {
  const view = window.StoffwendePageData;
  const status = document.querySelector("[data-orders-status]");
  const empty = document.querySelector("[data-orders-empty]");
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long" });
  let activeRequest;

  function toOrderView(order) {
    const items = order.items.map(item => ({
      name: item.name,
      quantity: item.quantity_metres,
      fulfilment: item.fulfilment,
      subtotal: item.subtotal_cents / 100,
    }));
    const methods = new Set(items.map(item => item.fulfilment));
    const total = order.total_cents / 100;
    return {
      id: order.reference, number: order.reference,
      dateLabel: date.format(new Date(order.created_at)), status: "confirmed",
      fulfilment: methods.size === 1 ? items[0].fulfilment : "mixed",
      items, subtotal: total, shipping: 0, total,
    };
  }

  function clearHistory() {
    activeRequest?.abort();
    view.render({ orders: [] });
    empty.hidden = true;
    status.textContent = "";
  }

  window.addEventListener("pagehide", clearHistory);
  window.addEventListener("pageshow", async () => {
    clearHistory();
    activeRequest = new AbortController();
    const { signal } = activeRequest;
    status.textContent = "Loading your orders…";
    try {
      const response = await fetch("/api/buyers/orders", { cache: "no-store", signal });
      if (response.status === 401) {
        status.textContent = "Log in as a buyer to see your orders.";
        return;
      }
      if (!response.ok) throw new Error("Order history unavailable");
      const orders = await response.json();
      if (signal.aborted) return;
      view.render({ orders: orders.map(toOrderView) });
      status.textContent = "";
    } catch {
      if (!signal.aborted) status.textContent = "Your orders could not be loaded. Refresh to try again.";
    }
  });
})();
