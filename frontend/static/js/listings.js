/* Reusable listing views. Supply saved listing data through StoffwendeListings.render().
   This file does not create accounts, publish listings, fetch data or store records. */
(() => {
  'use strict';
  const grid = document.querySelector('[data-listing-grid]');
  if (!grid) return;
  const P = window.StoffwendePricing;
  const dialogs = document.querySelector('[data-listing-dialogs]');
  const role = document.body.dataset.role || 'guest';
  const supplierView = role === 'supplier';
  const workspace = grid.dataset.listingGrid === 'workspace';
  const textures = new Set(['sage', 'denim', 'wool', 'linen', 'black', 'herringbone', 'satin']);
  let generation = 0;

  // One card layout is shared by both marketplaces and the public business profile.
  const cardTemplate = template(`
    <article class="product-card" data-fabric-card>
      <button class="product-visual swatch" type="button" data-open-dialog>
        <span class="fabric-info" data-text="highlight"></span>
        <span class="visual-arrow" aria-hidden="true">↗</span>
      </button>
      <div class="product-body">
        <p class="product-eyebrow" data-text="category"></p><h3 class="product-title" data-text="name"></h3>
        <p class="composition" data-text="composition"></p>
        <div class="price-row"><span class="price"><span data-text="price"></span><span class="per-metre"> / m</span></span><span class="available" data-text="stock"></span></div>
        <div class="product-meta"><span>Min. order <strong data-text="minimum"></strong></span><span data-text="width"></span></div>
        <p class="seller-location"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"></path><circle cx="12" cy="10" r="3"></circle></svg><a data-supplier-link data-text="supplierName"></a><span data-text="city"></span></p>
        <div class="fulfilment-badges" data-badges></div>
        <div class="card-purchase" data-planning-only data-buyer-only hidden><span data-card-quantity></span><strong data-card-total></strong></div>
      </div>
      <div class="card-bottom"><label class="compare-check" data-planning-only data-buyer-only hidden><input type="checkbox" data-compare-card>Compare</label><div class="card-actions"><button class="details-link" type="button" data-open-dialog>View fabric <span aria-hidden="true">↗</span></button></div></div>
    </article>`);


  const detailTemplate = template(`
    <dialog class="detail-dialog" data-generated-listing-dialog>
      <div class="dialog-header"><div><p class="eyebrow">DEADSTOCK FABRIC</p><h2 data-text="name"></h2></div><button class="close-button" type="button" data-close-dialog aria-label="Close fabric details">×</button></div>
      <div class="dialog-body detail-grid"><div class="detail-left"><div class="detail-swatch swatch" data-detail-image><span data-swatch-caption>Illustrative fabric swatch</span></div><dl class="detail-specs"><div><dt>Composition</dt><dd data-text="composition"></dd></div><div data-optional-spec="widthWeight"><dt>Width &amp; weight</dt><dd data-text="widthWeight"></dd></div><div><dt>Available</dt><dd data-text="stock"></dd></div><div data-optional-spec="bestFor"><dt>Best for</dt><dd data-text="bestFor"></dd></div></dl></div>
        <div class="detail-copy"><span class="price"><span data-text="price"></span><span class="per-metre"> / metre, incl. VAT</span></span><p data-text="description"></p><div class="seller-box"><a data-supplier-link><strong data-text="supplierName"></strong></a><span data-text="location"></span></div>
          <div class="quote-box" data-listing-terms><p class="quantity-label">Listing terms</p><p data-text="terms"></p><p data-text="fulfilment"></p></div>
          <form data-purchase-form data-buyer-only method="post">
            <input type="hidden" name="fabric_id"><label class="quantity-label">How much do you need?</label>
            <div class="quantity-input"><button type="button" data-quantity-adjust="-1" aria-label="Decrease quantity">−</button><input name="quantity" type="number" required aria-label="Quantity in metres"><span>metres</span><button type="button" data-quantity-adjust="1" aria-label="Increase quantity">+</button></div>
            <p class="hint" data-text="terms"></p><p class="quantity-label">How would you like to get it?</p><div class="method-options" data-method-options></div>
            <div class="quote-box" data-quote-box aria-live="polite"><div class="quote-line"><span>Fabric subtotal</span><span data-quote-subtotal></span></div><div class="quote-line"><span>Pickup / delivery</span><span data-quote-shipping></span></div><div class="quote-line total"><span>Total incl. VAT</span><strong data-quote-total></strong></div></div>
            <p class="error" data-quote-error hidden role="alert"></p><button class="primary full-width" type="submit">Add to bag <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14l1 14H4L5 7Z"></path><path d="M9 8V6a3 3 0 0 1 6 0v2"></path></svg></button><p class="hint" data-bag-status role="status"></p>
          </form>
          <button class="primary workspace-detail-action" type="button" data-edit-listing hidden>Edit fabric</button>
          <form data-listing-status-form data-frontend-form method="post" hidden><input type="hidden" name="fabric_id"><input type="hidden" name="status"><button class="secondary workspace-detail-action" type="submit"></button></form>
        </div>
      </div>
    </dialog>`);

  const workspaceTemplate = template(`
    <article class="product-card workspace-card" tabindex="0" role="button" aria-haspopup="dialog" data-open-dialog>
      <div class="product-visual swatch" data-workspace-image><span class="workspace-card-hint">View & edit</span></div>
      <div class="product-body"><div class="workspace-card-heading"><p class="product-eyebrow" data-text="type"></p><span class="listing-status" data-text="status"></span></div><h3 class="product-title" data-text="name"></h3><p class="composition" data-text="composition"></p><div class="price-row"><span class="price"><span data-text="price"></span><span class="per-metre"> / m</span></span><span class="available" data-text="stock"></span></div><div class="product-meta"><span>Min. order <strong data-text="minimum"></strong></span><span data-text="width"></span></div><p class="workspace-card-region" data-text="region"></p></div>
    </article>`);

  function template(markup) {
    const node = document.createElement('template');
    node.innerHTML = markup.trim(); // Static component markup only; values use textContent below.
    return node;
  }
  const clone = source => source.content.firstElementChild.cloneNode(true);
  function fill(node, values) {
    node.querySelectorAll('[data-text]').forEach(element => { element.textContent = values[element.dataset.text] ?? ''; });
  }
  const metres = value => P.metres(value);
  function normalise(input) {
    if (!input || typeof input !== 'object') throw new TypeError('Each listing must be an object.');
    const value = {...input};
    for (const key of ['id', 'name', 'type', 'region', 'supplierId', 'supplierName', 'city']) {
      if (!['string', 'number'].includes(typeof value[key]) || !String(value[key]).trim()) throw new TypeError(`Listing ${key} is required.`);
      value[key] = String(value[key]);
    }
    for (const key of ['price', 'stock', 'minimum', 'step']) {
      if (value[key] === '' || value[key] == null || !Number.isFinite(Number(value[key]))) throw new TypeError(`Listing ${key} must be a number.`);
      value[key] = Number(value[key]);
    }
    if (value.price <= 0 || value.stock < 0 || value.minimum <= 0 || value.step <= 0) throw new TypeError('Listing price, minimum and step must be positive; stock cannot be negative.');
    for (const key of ['pickup', 'delivery']) {
      if (typeof value[key] !== 'boolean') throw new TypeError(`Listing ${key} must be true or false.`);
    }
    if (!value.pickup && !value.delivery) throw new TypeError('A listing must offer pickup or delivery.');
    value.deliveryMinimum = Number(value.deliveryMinimum ?? value.minimum);
    value.shipping = Number(value.shipping ?? 0);
    if (value.delivery && (!Number.isFinite(value.deliveryMinimum) || value.deliveryMinimum < value.minimum || !Number.isFinite(value.shipping) || value.shipping < 0)) throw new TypeError('Check the listing delivery minimum and fee.');
    value.width = value.width == null || value.width === '' ? null : Number(value.width);
    if (value.width !== null && (!Number.isFinite(value.width) || value.width <= 0)) throw new TypeError('Listing width must be positive.');
    value.status = value.status ?? 'published';
    if (!['published', 'paused', 'draft'].includes(value.status)) throw new TypeError('Listing status must be published, paused or draft.');
    return value;
  }
  function attributes(node, value) {
    Object.assign(node.dataset, {fabricId:value.id, name:value.name, type:value.type, region:value.region,
      search:[value.name,value.type,value.composition,value.supplierName,value.city,value.region].filter(Boolean).join(' '),
      price:String(value.price), stock:String(value.stock), minimum:String(value.minimum), step:String(value.step),
      deliveryMinimum:String(value.deliveryMinimum), shipping:String(value.shipping), pickup:value.pickup?'1':'0', delivery:value.delivery?'1':'0'});
  }
  function labels(value) {
    const location = [value.city, value.region].filter(Boolean).join(', ');
    const fulfilment = [value.pickup?'Factory pickup available.':null,value.delivery?`Seller delivery from ${metres(value.deliveryMinimum)} · ${P.euro(value.shipping)}.`:null].filter(Boolean).join(' ');
    return {...value, price:P.euro(value.price), stock:`${metres(value.stock)} available`, minimum:metres(value.minimum), width:value.width?`${value.width} cm wide`:'',
      city:` · ${value.city}`, location, status:value.status.charAt(0).toUpperCase()+value.status.slice(1),
      category:[value.type,value.colour].filter(Boolean).join(' · '), quantities:`Minimum ${metres(value.minimum)} · ${metres(value.stock)} available`,
      highlight:value.highlight || (value.minimum<=3?'Small orders welcome':value.pickup?'Factory pickup available':'Seller delivery available'),
      widthWeight:[value.width?`${value.width} cm`:null,Number(value.weightGsm)>0?`${Number(value.weightGsm)} g/m²`:null].filter(Boolean).join(' · '),
      bestFor:Array.isArray(value.bestFor)?value.bestFor.join(' · '):value.bestFor || '',
      terms:`Minimum ${metres(value.minimum)} · Increments of ${metres(value.step)}`, fulfilment};
  }

  function supplierLinks(node, value) {
    node.querySelectorAll('[data-supplier-link]').forEach(link => {
      const query = new URLSearchParams({supplier_id:value.supplierId, view:role});
      link.setAttribute('href', `business-profile.html?${query}`);
      link.setAttribute('data-role-link', '');
    });
  }
  function image(node, value) {
    const defaults={Denim:/black/i.test(value.colour || '')?'black':'denim','Coat fabric':'wool',Cotton:'sage',Linen:'linen',Lining:'satin',Upholstery:'herringbone'};
    node.classList.add(textures.has(value.texture)?value.texture:defaults[value.type] || 'sage');
    if (!value.imageUrl) return;
    const url = new URL(String(value.imageUrl), location.href);
    if (!['http:', 'https:'].includes(url.protocol)) throw new TypeError('Fabric image URL must use http or https.');
    const photo = document.createElement('img');photo.src=url.href;photo.alt=value.name;photo.className='listing-photo';photo.loading='lazy';
    node.classList.add('listing-image-container');node.prepend(photo);
  }

  function makeCard(value, dialogId) {
    const card = clone(workspace?workspaceTemplate:cardTemplate);
    attributes(card,value);fill(card,labels(value));supplierLinks(card,value);
    card.querySelectorAll('[data-open-dialog]').forEach(button => { button.dataset.openDialog=dialogId; });
    if (workspace) {
      card.dataset.openDialog=dialogId;card.setAttribute('aria-label',`Details for ${value.name}`);
      image(card.querySelector('[data-workspace-image]'),value);
    } else {
      const visual=card.querySelector('.product-visual');visual.setAttribute('aria-label',`View ${value.name}`);image(visual,value);
      const badges=card.querySelector('[data-badges]');
      for (const method of ['pickup','delivery']) {
        if(!value[method])continue;
        const badge=document.createElement('span');
        const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
        icon.innerHTML=method==='pickup'?'<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"></path><circle cx="12" cy="10" r="3"></circle>':'<path d="M2 5h12v12H2zM14 9h4l4 5v3h-8"></path><circle cx="6" cy="18" r="2"></circle><circle cx="18" cy="18" r="2"></circle>';
        badge.append(icon,document.createTextNode(method==='pickup'?'Pickup':`Delivery from ${metres(value.deliveryMinimum)}`));badges.append(badge);
      }
      if (supplierView) card.querySelectorAll('[data-buyer-only]').forEach(element => element.remove());
      const planning=document.body.hasAttribute('data-planning')&&!supplierView&&grid.dataset.listingGrid==='marketplace';
      card.querySelectorAll('[data-planning-only]').forEach(element=>{element.hidden=!planning;});
    }
    return card;
  }

  function makeDetail(value, dialogId, staging) {
    const dialog=clone(detailTemplate);dialog.id=dialogId;fill(dialog,labels(value));supplierLinks(dialog,value);
    const title=dialog.querySelector('h2');title.id=`${dialogId}-title`;dialog.setAttribute('aria-labelledby',title.id);
    image(dialog.querySelector('[data-detail-image]'),value);
        dialog.querySelector('[data-swatch-caption]').hidden=Boolean(value.imageUrl);
    dialog.querySelector('[data-text="description"]').hidden=!value.description;
    const display=labels(value);
    dialog.querySelectorAll('[data-optional-spec]').forEach(element=>{element.hidden=!display[element.dataset.optionalSpec];});
    const form=dialog.querySelector('[data-purchase-form]');
    if (supplierView || workspace) {
      form.remove();
    } else {
      dialog.querySelector('[data-listing-terms]').remove();attributes(form,value);
      form.elements.fabric_id.value=value.id;
            form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (form.dataset.saving === 'true') return;

        const fields = new FormData(form);
        const status = form.querySelector('[data-bag-status]');
        form.dataset.saving = 'true';
        status.textContent = 'Saving to your bag…';

        try {
          const response = await fetch('/api/bag/items', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fabric_id: Number(fields.get('fabric_id')),
              quantity_metres: Number(fields.get('quantity')),
              fulfilment: fields.get('fulfilment'),
            }),
          });

          if (!response.ok) {
            const error = await response.json();
            status.textContent = typeof error.detail === 'string'
              ? error.detail
              : 'Please check the quantity and fulfilment option.';
            return;
          }

          const saved = await response.json();
          document.dispatchEvent(new Event('stoffwende:bag-saved'));
          status.textContent =
            `Saved to your bag: ${saved.quantity_metres} m of ${saved.name}.`;
        } catch {
          status.textContent = 'Could not confirm the save. Please try again.';
        } finally {
          delete form.dataset.saving;
        }
      });
      const quantity=form.elements.quantity;quantity.min=String(value.minimum);quantity.max=String(value.stock);quantity.step=String(value.step);
      quantity.value=String(P.suggestedQuantity({min:value.minimum,step:value.step,deliveryMinimum:value.deliveryMinimum},value.minimum,value.pickup?'pickup':'delivery'));
      const methods=form.querySelector('[data-method-options]');
      for (const method of ['pickup','delivery']) {
        if (!value[method]) continue;
        const label=document.createElement('label');label.className='method-option';
        const radio=document.createElement('input');radio.type='radio';radio.name='fulfilment';radio.value=method;radio.checked=methods.children.length===0;
        const text=document.createElement('span');text.textContent=method==='pickup'?'Factory pickup':'Seller delivery';
        const small=document.createElement('small');small.textContent=method==='pickup'?`${value.city} · Free`:`From ${metres(value.deliveryMinimum)} · ${P.euro(value.shipping)}`;
        text.append(small);label.append(radio,text);methods.append(label);
      }
    }
    if (workspace) {
      const statusForm=dialog.querySelector('[data-listing-status-form]');statusForm.hidden=false;statusForm.dataset.revision=value.revision;
      statusForm.elements.fabric_id.value=value.id;statusForm.elements.status.value=value.status==='published'?'paused':'published';
      statusForm.querySelector('button').textContent=value.status==='published'?'Pause listing':value.status==='draft'?'Publish listing':'Resume listing';
      const edit=makeEditor(value,`${dialogId}-edit`);if(edit){staging.append(edit);const button=dialog.querySelector('[data-edit-listing]');button.hidden=false;button.dataset.openDialog=edit.id;}
    }
    return dialog;
  }
  function makeEditor(value, id) {
    const source=document.getElementById('new-listing');if(!source)return null;
    const editor=source.cloneNode(true);editor.id=id;editor.setAttribute('data-generated-listing-dialog','');editor.setAttribute('aria-label',`Edit ${value.name}`);
    editor.querySelector('h2').textContent='Edit fabric';
    editor.querySelectorAll('[id]').forEach(element=>{const old=element.id;element.id=`${id}-${old}`;editor.querySelectorAll('[data-preview-id]').forEach(input=>{if(input.dataset.previewId===old)input.dataset.previewId=element.id;});});
    editor.setAttribute('aria-labelledby', editor.querySelector('h2').id);
    const form=editor.querySelector('form');form.dataset.listingId=value.id;form.dataset.revision=value.revision;
    for (const [name, fieldValue] of Object.entries({...value,delivery_minimum:value.deliveryMinimum})) {
      const input=form.elements.namedItem(name);if(!input||input.type==='file')continue;
      if(input.type==='checkbox'){input.checked=Boolean(fieldValue);continue;}
      if(input.tagName==='SELECT' && !Array.from(input.options).some(option=>option.value===String(fieldValue))) {const option=document.createElement('option');option.value=String(fieldValue);option.textContent=String(fieldValue);input.append(option);}
      input.value=fieldValue??'';
    }
    form.querySelectorAll('input[type="file"]').forEach(input=>{input.value='';});
    const hidden=document.createElement('input');hidden.type='hidden';hidden.name='fabric_id';hidden.value=value.id;form.prepend(hidden);
    form.querySelector('[type="submit"]').textContent='Save changes';
    form.querySelectorAll('[data-form-preview-status]').forEach(status=>status.remove());
    const preview=form.querySelector('img');if(preview){preview.hidden=true;preview.removeAttribute('src');}
    return editor;
  }
  function render(input) {
    if (!Array.isArray(input)) throw new TypeError('Pass an array of saved listings to StoffwendeListings.render().');
    const values=input.map(normalise), ids=new Set();
    values.forEach(value=>{if(ids.has(value.id))throw new TypeError(`Duplicate listing id: ${value.id}`);ids.add(value.id);});
    const supplierId = workspace ? null : new URLSearchParams(location.search).get('supplier_id') || grid.dataset.supplierId;
    const visible=values.filter(value=>(workspace||value.status==='published')&&(!supplierId||value.supplierId===supplierId));
    // Build first so invalid data leaves the currently rendered view intact.
    const cards=document.createDocumentFragment(),details=document.createDocumentFragment();generation++;
    visible.forEach((value,index)=>{
      const id=`fabric-${generation}-${index}`;
      if(value.imageUrl){const url=new URL(String(value.imageUrl),location.href);if(!['http:','https:'].includes(url.protocol))throw new TypeError('Fabric image URL must use http or https.');}
      cards.append(makeCard(value,id));
      details.append(makeDetail(value,id,details));
    });
    dialogs.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
    grid.replaceChildren(cards);dialogs.replaceChildren(details);
    document.querySelectorAll('[data-listings-empty]').forEach(empty=>{empty.hidden=visible.length>0;});
    document.querySelectorAll('[data-listing-count]').forEach(count=>{count.textContent=workspace?String(visible.length):`${visible.length} listing${visible.length===1?'':'s'}`;});
    document.dispatchEvent(new CustomEvent('stoffwende:listings-updated',{detail:{count:visible.length}}));
    return visible.length;
  }
  window.StoffwendeListings=Object.freeze({render});
  const initial=document.getElementById('fabric-listings-data');
  render(initial?JSON.parse(initial.textContent):[]);
})();
