async function loadCatalogue() {
  const regionsByCity = {
    "Mönchengladbach": "North Rhine-Westphalia",
    "Augsburg": "Bavaria",
    "Stuttgart": "Baden-Württemberg",
  };

  try {
    const publicPage = document.body.dataset.page === "business-profile";
    let profileId;
    if (publicPage) {
      const requested = new URLSearchParams(location.search).get("supplier_id");
      const message = document.querySelector("[data-business-empty]");
      if (!requested || !/^[1-9]\d*$/.test(requested)) {
        message.textContent = "Select a supplier from the marketplace to view their business profile.";
        return;
      }
      const result = await fetch("/api/suppliers/" + requested + "/profile", {cache: "no-store"});
      if (!result.ok) {
        message.textContent = result.status === 404 ? "Business profile not found." : "Could not load the business profile.";
        return;
      }
      const business = await result.json();
      profileId = business.id;
      window.StoffwendePageData.render({business});
    }
    const workspace = document.body.dataset.page === "supplier-workspace";
    const response = await fetch(workspace ? "/api/suppliers/fabrics" : "/api/fabrics", {cache: "no-store"});
    if (!response.ok) {
      throw new Error(`Catalogue request failed: ${response.status}`);
    }

    const fabrics = await response.json();

    const listings = fabrics.filter(fabric => !publicPage || fabric.supplier_id === profileId).map((fabric) => ({
      id: fabric.id,
      name: fabric.name,
      status: fabric.status,
      revision: fabric.revision,
      type: fabric.fabric_type,
      colour: fabric.colour,
      imageUrl: fabric.has_photo ? `/api/fabrics/${fabric.id}/photo` : fabric.image_url ?? null,
      description: fabric.description ?? '',
      highlight: fabric.highlight ?? '',
      weightGsm: fabric.weight_gsm ?? null,
      bestFor: fabric.best_for ?? '',
      composition: fabric.composition,
      supplierId: fabric.supplier_id,
      supplierName: fabric.supplier,
      city: fabric.city,
      region: fabric.region || regionsByCity[fabric.city] || "Region unspecified",
      price: fabric.price_cents_per_metre / 100,
      stock: fabric.available_metres,
      minimum: fabric.minimum_order_metres,
      width: fabric.width_cm,
      pickup: fabric.pickup,
      delivery: fabric.delivery_from_metres !== null,
      deliveryMinimum: fabric.delivery_from_metres,
      step: 1,
      shipping: fabric.delivery_fee_cents / 100,
    }));

    window.StoffwendeListings.render(listings);
  } catch (error) {
    console.error("Could not load the fabric catalogue.", error);
    const message = document.querySelector("[data-listings-empty]");
    message.hidden = false;
    message.textContent =
      "The fabric catalogue could not be loaded. Please refresh to try again.";
  }
}

window.addEventListener("pageshow", loadCatalogue);
