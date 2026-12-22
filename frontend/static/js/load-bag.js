async function loadBag() {
  const title = document.querySelector("[data-bag-title]");
  const emptyPanel = document.querySelector("[data-bag-empty]");
  title.textContent = "Loading your bag…";
  emptyPanel.hidden = true;

  try {
    const response = await fetch("/api/bag", { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Bag request failed (${response.status})`);
    }

    const saved = await response.json();
    const items = saved.items.map((item) => ({
      id: item.line_id,
      fabricId: item.fabric_id,
      name: item.name,
      supplierId: item.supplier_id,
      supplierName: item.supplier,
      quantity: item.quantity_metres,
      minimum: item.minimum_order_metres,
      step: 1,
      stock: item.available_metres,
      unitPrice: item.price_cents_per_metre / 100,
      subtotal: item.subtotal_cents / 100,
      fulfilment: item.fulfilment,
      pickup: Boolean(item.pickup),
      delivery: item.delivery_from_metres !== null,
      deliveryMinimum: Math.max(
        item.minimum_order_metres,
        item.delivery_from_metres ?? 0
      ),
    }));

    const subtotal = saved.subtotal_cents / 100;
    window.StoffwendePageData.render({
      bag: {
        items,
        subtotal,
        shipping: 0,
        total: subtotal,
        canCheckout: true,
      },
    });
  } catch (error) {
    console.error("Could not load the buyer bag.", error);
    title.textContent = "Your bag could not be loaded. Refresh to try again.";
  }
}

loadBag();

const placeOrder = document.querySelector("[data-finalise-order]");
const orderFeedback = document.querySelector("[data-order-feedback]");
placeOrder.addEventListener("click", async () => {
  if (placeOrder.disabled || document.querySelector("[data-cart-line][data-saving]")) return;
  const lines = document.querySelector("[data-bag-lines]");
  lines.inert = true;
  placeOrder.disabled = true;
  orderFeedback.textContent = "Placing your demo order…";
  try {
    const response = await fetch("/api/bag/checkout", { method: "POST" });
    const result = await response.json();
    if (!response.ok) {
      orderFeedback.textContent = typeof result.detail === "string"
        ? result.detail : "Please review your bag before placing the order.";
      await loadBag();
      return;
    }
    const total = new Intl.NumberFormat("en-IE", {
      style: "currency", currency: "EUR",
    }).format(result.total_cents / 100);
    window.StoffwendePageData.render({ bag: null });
    orderFeedback.textContent = `Demo order ${result.reference} confirmed. Total: ${total}.`;
    if (result.in_buyer_history) {
      const link = document.createElement("a");
      link.className = "text-button";
      link.href = "buyer_orders.html";
      link.textContent = "View my orders";
      orderFeedback.append(" ", link);
    }
  } catch {
    orderFeedback.textContent = "Could not confirm the order. Refresh and check your bag before trying again.";
  } finally {
    lines.inert = false;
    placeOrder.disabled = false;
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (!form.matches("[data-cart-edit], [data-cart-remove]")) return;
  event.preventDefault();
  const line = form.closest("[data-cart-line]");
  if (line.dataset.saving) return;
  line.dataset.saving = "true";
  const errorBox = line.querySelector("[data-line-error]");
  const options = { method: "DELETE" };
  if (form.matches("[data-cart-edit]")) {
    options.method = "PUT";
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify({
      quantity_metres: Number(form.elements.quantity.value),
      fulfilment: form.elements.fulfilment.value,
    });
  }
  try {
    const response = await fetch("/api/bag/items/" + encodeURIComponent(form.elements.line_id.value), options);
    if (!response.ok) {
      const result = await response.json();
      throw new Error(typeof result.detail === "string" ? result.detail : "Please check your selection.");
    }
    await loadBag();
  } catch (error) {
    errorBox.textContent = error.message;
    errorBox.hidden = false;
  } finally {
    delete line.dataset.saving;
  }
});
