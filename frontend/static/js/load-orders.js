(() => {
  const view = window.StoffwendePageData;
  const status = document.querySelector("[data-orders-status]");
  const empty = document.querySelector("[data-orders-empty]");
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long" });
  const supplier = document.body.dataset.page === "supplier-orders";
  const endpoint = supplier ? "/api/suppliers/orders" : "/api/buyers/orders";
  const labels = {
    confirmed: "Confirmed",
    ready_for_pickup: "Ready for pickup",
    dispatched: "Dispatched",
  };
  let activeRequest;

  function toOrderView(order) {
    const items = order.items.map(item => ({
      name: item.name,
      lineId: item.line_id,
      status: item.status,
      statusLabel: labels[item.status],
      quantity: item.quantity_metres,
      fulfilment: item.fulfilment,
      subtotal: item.subtotal_cents / 100,
    }));
    const methods = new Set(items.map(item => item.fulfilment));
    const statuses = new Set(items.map(item => item.status));
    const summary = statuses.size === 1 ? items[0].status : "mixed";
    const total = order.total_cents / 100;
    return {
      id: order.reference, number: order.reference,
      dateLabel: date.format(new Date(order.created_at)), status: summary,
      statusLabel: labels[summary] || "Mixed statuses",
      fulfilment: methods.size === 1 ? items[0].fulfilment : "mixed",
      items, subtotal: (order.total_cents - order.shipping_cents) / 100, shipping: order.shipping_cents / 100, total,
    };
  }

  function clearHistory() {
    activeRequest?.abort();
    view.render({ orders: [] });
    empty.hidden = true;
    status.textContent = "";
  }

  window.addEventListener("pagehide", clearHistory);
  async function loadOrders() {
    clearHistory();
    activeRequest = new AbortController();
    const { signal } = activeRequest;
    status.textContent = "Loading your orders…";
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal });
      if (response.status === 401) {
        status.textContent = supplier ? "Log in as a supplier to see your orders." : "Log in as a buyer to see your orders.";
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
  }

  window.addEventListener("pageshow", loadOrders);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") loadOrders();
  });

  if (supplier) document.addEventListener("click", async event => {
    const button = event.target.closest("[data-update-fulfilment]");
    if (!button || button.disabled) return;
    button.disabled = true;
    const feedback = button.parentElement.querySelector("[role=status]");
    try {
      const response = await fetch("/api/suppliers/order-items/" + button.dataset.lineId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: button.dataset.updateFulfilment }),
      });
      if (!response.ok) throw new Error("Update failed");
      await loadOrders();
      if (!status.textContent) status.textContent = "Fulfilment updated.";
    } catch {
      feedback.textContent = "Could not update this item. Check your sign-in and try again.";
      button.disabled = false;
    }
  });
})();
