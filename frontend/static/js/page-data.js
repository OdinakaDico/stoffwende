/* Data-driven page views. No requests, authentication, record creation or storage.
   Call StoffwendePageData.render({...}) with data returned by your backend. */
(() => {
  'use strict';
  const P=window.StoffwendePricing;
  const supplier=document.body.dataset.role==='supplier';
  let currentBag=null,currentAccount=null,currentCheckout=null,orderGeneration=0;
  const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);
  const text=value=>value==null?'':String(value);
  const money=value=>P.euro(value);
  const metres=value=>P.metres(value);
  const label=value=>text(value).replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
  function node(markup){const template=document.createElement('template');template.innerHTML=markup.trim();return template.content.firstElementChild.cloneNode(true);}
  function fill(root,values){root.querySelectorAll('[data-field]').forEach(element=>{element.textContent=text(values[element.dataset.field]);});}
  function number(value,name,minimum=0){if(value==null||value===''||!Number.isFinite(Number(value))||Number(value)<minimum)throw new TypeError(`${name} must be a valid number.`);return Number(value);}
  function required(value,name){if(value==null||!text(value).trim())throw new TypeError(`${name} is required.`);return text(value);}
  function unique(values,key){const ids=new Set();values.forEach(value=>{if(ids.has(value[key]))throw new TypeError(`Duplicate ${key}: ${value[key]}`);ids.add(value[key]);});}
  function safeUrl(value){if(!value)return null;try{const url=new URL(text(value),location.href);return ['http:','https:'].includes(url.protocol)?url.href:null;}catch{return null;}}
  function notify(){document.dispatchEvent(new CustomEvent('stoffwende:content-updated'));}
  function setFormValues(form,values){if(!form)return;for(const [name,value] of Object.entries(values)){const input=form.elements.namedItem(name);if(input&&input.type!=='password'&&input.type!=='file')input.value=text(value);}}

  // One bag row is cloned for every saved bag item.
  const bagRow=`<article class="cart-line" data-cart-line><div class="swatch sage listing-image-container" data-cart-image></div><div><h3 data-field="name"></h3><p data-field="supplier"></p><form class="cart-edit" data-cart-edit method="post"><input type="hidden" name="line_id"><label>Metres<input name="quantity" type="number" required></label><select name="fulfilment" aria-label="Fulfilment"></select><button class="secondary" type="submit">Update</button></form><p class="error" data-line-error hidden></p></div><div><strong data-field="subtotal"></strong><form data-cart-remove method="post"><input type="hidden" name="line_id"><button class="text-button" type="submit">Remove</button></form></div></article>`;
  function normaliseBag(input){
    if(input==null)return null;
    if(!Array.isArray(input.items))throw new TypeError('bag.items must be an array.');
    const bag={...input};
    bag.items=input.items.map(value=>{
      const item={...value};
      for(const key of ['id','fabricId','name','supplierId','supplierName'])item[key]=required(item[key],`Bag item ${key}`);
      for(const key of ['quantity','minimum','step'])item[key]=number(item[key],`Bag item ${key}`,Number.MIN_VALUE);
      for(const key of ['stock','unitPrice','subtotal'])item[key]=number(item[key],`Bag item ${key}`);
      if(!['pickup','delivery'].includes(item.fulfilment))throw new TypeError('Bag item fulfilment must be pickup or delivery.');
      if(typeof item.pickup!=='boolean'||typeof item.delivery!=='boolean')throw new TypeError('Bag fulfilment flags must be booleans.');
      item.deliveryMinimum=number(item.deliveryMinimum??item.minimum,'Delivery minimum',item.minimum);
      return item;
    });
    unique(bag.items,'id');
    if(bag.items.length)for(const key of ['subtotal','shipping','total'])bag[key]=number(bag[key],`Bag ${key}`);
    if(bag.shippingBreakdown!=null&&!Array.isArray(bag.shippingBreakdown))throw new TypeError('shippingBreakdown must be an array.');
    bag.shippingBreakdown=(bag.shippingBreakdown||[]).map(value=>({...value,amount:number(value.amount,'Seller delivery amount')}));
    bag.canCheckout=bag.canCheckout===true;
    return bag;
  }
  function syncCartForm(form){
    const quantity=Number(form.elements.quantity.value),select=form.elements.fulfilment;
    const delivery=select.querySelector('[value="delivery"]');
    if(delivery){delivery.disabled=quantity<Number(form.dataset.deliveryMinimum);if(delivery.disabled&&select.value==='delivery')select.value=select.querySelector('[value="pickup"]')?'pickup':'';}
    const message=!select.value?'Choose an available fulfilment option.':'';
    select.setCustomValidity(message);
    const error=form.closest('[data-cart-line]').querySelector('[data-line-error]');error.hidden=!message;error.textContent=message;
  }
  function makeBagRow(item){
    const row=node(bagRow);fill(row,{name:item.name,supplier:`${item.supplierName} · ${money(item.unitPrice)}/m`,subtotal:money(item.subtotal)});
    row.querySelectorAll('[name="line_id"]').forEach(input=>{input.value=item.id;});
    const form=row.querySelector('[data-cart-edit]'),quantity=form.elements.quantity;
    quantity.min=text(item.minimum);quantity.max=text(item.stock);quantity.step=text(item.step);quantity.value=text(item.quantity);
    form.dataset.deliveryMinimum=text(item.deliveryMinimum);
    const select=form.elements.fulfilment;select.setAttribute('aria-label',`Fulfilment for ${item.name}`);
    for(const method of ['pickup','delivery']){if(!item[method])continue;const option=document.createElement('option');option.value=method;option.textContent=method==='pickup'?'Factory pickup':`Seller delivery from ${metres(item.deliveryMinimum)}`;select.append(option);}
    select.value=item.fulfilment;syncCartForm(form);
    const imageUrl=safeUrl(item.imageUrl);if(imageUrl){const image=document.createElement('img');image.className='listing-photo';image.src=imageUrl;image.alt=item.name;row.querySelector('[data-cart-image]').append(image);}
    return row;
  }
  function checkoutFields(){
    const form=document.querySelector('[data-checkout-form]');if(!form)return;
    const checkout=currentCheckout||{},account=currentAccount||{};
    const address=checkout.address||account.billingAddress||{};
    setFormValues(form,{bag_id:currentBag?.id,email:checkout.email??account.email,name:address.name,street:address.street,postcode:address.postcode,city:address.city,country:address.country,notes:checkout.notes});
    window.StoffwendeBuyerUI?.setBillingAddress(address);
    if (checkout.paymentMethod) window.StoffwendeBuyerUI?.setPaymentMethod(checkout.paymentMethod);
  }
  function renderBag(bag){
    currentBag=bag;
    const items=bag?.items||[];
    document.querySelectorAll('header .bag-button .count').forEach(count=>{count.textContent=text(items.length);});
    const title=document.querySelector('[data-bag-title]');if(title)title.textContent=`Your fabric bag (${items.length})`;
    document.querySelectorAll('[data-bag-content]').forEach(section=>{section.hidden=!items.length;});
    document.querySelectorAll('[data-bag-empty]').forEach(section=>{section.hidden=items.length>0;});
    const lines=document.querySelector('[data-bag-lines]');if(lines)lines.replaceChildren(...items.map(makeBagRow));
    const review=document.querySelector('[data-checkout-lines]');if(review){review.replaceChildren();for(const item of items){const line=node('<div class="review-line"><span data-field="description"></span><span data-field="subtotal"></span></div>');fill(line,{description:`${item.name} · ${metres(item.quantity)} · ${item.fulfilment==='pickup'?'Factory pickup':'Seller delivery'}`,subtotal:money(item.subtotal)});review.append(line);}}
    document.querySelectorAll('[data-bag-amount]').forEach(amount=>{amount.textContent=items.length?money(bag[amount.dataset.bagAmount]):'';});
    const breakdown=document.querySelector('[data-shipping-breakdown]');if(breakdown){breakdown.replaceChildren();breakdown.hidden=!items.length||!bag.shippingBreakdown.length;for(const delivery of bag?.shippingBreakdown||[]){const line=node('<div class="review-line"><span data-field="supplier"></span><span data-field="amount"></span></div>');fill(line,{supplier:delivery.supplierName,amount:money(delivery.amount)});breakdown.append(line);}}
    const allowed=items.length>0&&bag.canCheckout;
    const finalise=document.querySelector('[data-finalise-order]');if(finalise)finalise.hidden=!allowed;
    const form=document.querySelector('[data-checkout-form]');if(form)form.hidden=!allowed;
    document.querySelectorAll('[data-bag-blocked]').forEach(message=>{message.hidden=!items.length||allowed;});
    checkoutFields();
  }

  // Both order tables use this row and modal renderer, with supplier-only controls.
  function normaliseOrders(input){
    if(!Array.isArray(input))throw new TypeError('orders must be an array.');
    const values=input.map(value=>{
      const order={...value};for(const key of ['id','number','status'])order[key]=required(order[key],`Order ${key}`);
      for(const key of ['subtotal','shipping','total'])order[key]=number(order[key],`Order ${key}`);
      for(const key of ['paid','balance'])if(order[key]!=null)order[key]=number(order[key],`Order ${key}`);
      if(!['pickup','delivery','mixed'].includes(order.fulfilment))throw new TypeError('Order fulfilment must be pickup, delivery or mixed.');
      if(!Array.isArray(order.items)||!order.items.length)throw new TypeError('Order items are required.');
      order.items=order.items.map(item=>({...item,name:required(item.name,'Order fabric name'),quantity:number(item.quantity,'Order quantity',Number.MIN_VALUE),subtotal:number(item.subtotal,'Order fabric subtotal')}));
      if(order.allowedStatuses!=null&&!Array.isArray(order.allowedStatuses))throw new TypeError('allowedStatuses must be an array.');
      order.allowedStatuses=(order.allowedStatuses||[]).map(status=>({value:required(status.value,'Status value'),label:required(status.label,'Status label')}));
      return order;
    });unique(values,'id');return values;
  }
  const orderModal=`<dialog class="detail-dialog" data-generated-order-dialog><div class="dialog-header"><div><p class="eyebrow">ORDER DETAILS</p><h2 data-field="number"></h2></div><button class="close-button" type="button" data-close-dialog aria-label="Close order details">×</button></div><div class="dialog-body"><div class="flex items-center justify-between gap-[12px]"><p data-field="description"></p><strong data-field="total"></strong></div><div class="review-block" data-order-items></div><div class="review-block" data-order-summary></div><div data-order-tracking></div><div data-order-actions></div></div></dialog>`;
  function methodName(method){return method==='pickup'?'Factory pickup':method==='delivery'?'Seller delivery':'Pickup and delivery';}
  function makeOrderModal(order,id){
    const dialog=node(orderModal);dialog.id=id;const heading=dialog.querySelector('h2');heading.id=`${id}-title`;dialog.setAttribute('aria-labelledby',heading.id);
    fill(dialog,{number:order.number,description:[order.dateLabel,methodName(order.fulfilment),order.statusLabel||label(order.status)].filter(Boolean).join(" · "),total:money(order.total)});
    for (const item of order.items) {
      const line=node('<div class="review-line"><span data-field="description"></span><span data-field="subtotal"></span></div>');
      fill(line, {
        description: [item.name, metres(item.quantity), item.fulfilment && methodName(item.fulfilment), item.statusLabel].filter(Boolean).join(" · "),
        subtotal: money(item.subtotal),
      });
      if (supplier && item.status === "confirmed") {
        const pickup = item.fulfilment === "pickup";
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary";
        button.textContent = pickup ? "Mark ready for pickup" : "Mark dispatched";
        button.dataset.updateFulfilment = pickup ? "ready_for_pickup" : "dispatched";
        button.dataset.lineId = item.lineId;
        const feedback = document.createElement("span");
        feedback.setAttribute("role", "status");
        line.append(button, feedback);
      }
      dialog.querySelector("[data-order-items]").append(line);
    }
    for(const [key,description] of [['subtotal','Fabric subtotal'],['shipping','Delivery'],['paid','Paid'],['balance','Balance at collection']]){
      if(order[key]==null)continue;const line=node('<div class="review-line"><span data-field="description"></span><span data-field="amount"></span></div>');fill(line,{description,amount:money(order[key])});dialog.querySelector('[data-order-summary]').append(line);
    }
    const tracking=dialog.querySelector('[data-order-tracking]');
    if(order.tracking?.number){const p=document.createElement('p');p.textContent=[order.tracking.carrier,order.tracking.number].filter(Boolean).join(' · ');tracking.append(p);const url=safeUrl(order.tracking.url);if(url){const link=document.createElement('a');link.className='text-button';link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Track delivery';tracking.append(link);}}
    const actions=dialog.querySelector('[data-order-actions]');
    if(supplier){
      if(order.allowedStatuses.length){
        const form=node('<form class="seller-form checkout-fields mt-[20px]" data-frontend-form method="post"><input type="hidden" name="order_id"><label class="span-2">Order status<select name="status"></select></label><label>Delivery company<input name="carrier"></label><label>Tracking number<input name="tracking"></label><label class="span-2" data-code-field>Buyer’s collection code<input name="collection_code" autocomplete="off"></label><button class="primary span-2" type="submit">Update order</button></form>');
        form.elements.order_id.value=order.id;
        const statuses=[...order.allowedStatuses];if(!statuses.some(status=>status.value===order.status))statuses.unshift({value:order.status,label:order.statusLabel||label(order.status)});
        statuses.forEach(status=>{const option=document.createElement('option');option.value=status.value;option.textContent=status.label;form.elements.status.append(option);});form.elements.status.value=order.status;
        setFormValues(form,{carrier:order.tracking?.carrier,tracking:order.tracking?.number});form.querySelector('[data-code-field]').hidden=order.fulfilment==='delivery';actions.append(form);
      }
    }else{
      if(order.collectionCode){const code=document.createElement('p');code.textContent=`Your collection code: ${text(order.collectionCode)}`;actions.append(code);}
      if(order.canCancel===true){const cancel=node('<details class="mt-[18px]"><summary class="text-button">Cancel order</summary><form class="seller-form mt-[14px]" data-frontend-form method="post"><p>Cancel the fabrics in this order?</p><input type="hidden" name="order_id"><button class="primary" type="submit">Confirm cancellation</button></form></details>');cancel.querySelector('[name="order_id"]').value=order.id;actions.append(cancel);}
    }
    return dialog;
  }
  function renderOrders(orders){
    const tbody=document.querySelector('[data-orders-body]');if(!tbody)return;
    const host=document.querySelector('[data-order-dialogs]');host.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
    const rows=document.createDocumentFragment(),modals=document.createDocumentFragment();orderGeneration++;
    const search=document.querySelector('[data-table-search="orders-table"]'),query=search.value.trim().toLocaleLowerCase();let matches=0;
    for(const [index,order] of orders.entries()){
      const id=`order-${orderGeneration}-${index}`;
      const row=node('<tr data-table-row tabindex="0" aria-haspopup="dialog"><th scope="row"></th></tr>');row.dataset.openDialog=id;row.querySelector('th').textContent=order.number;
      if (order.dateLabel) {
        const date = document.createElement('small');
        date.className = 'block';
        date.textContent = order.dateLabel;
        row.querySelector('th').append(date);
      }
      const values=[order.items.map(item=>item.name).join(', ')];if(supplier)values.push(metres(order.items.reduce((sum,item)=>sum+item.quantity,0)));values.push(methodName(order.fulfilment),order.statusLabel||label(order.status),money(order.total));
      values.forEach((value,cellIndex)=>{
        const cell=document.createElement('td');
        if(cellIndex===values.length-2){const chip=document.createElement('span');chip.className='filter-chip inline-block';chip.textContent=value;cell.append(chip);}else cell.textContent=value;
        if(cellIndex===values.length-1)cell.className='orders-amount';
        if(cellIndex===values.length-3)cell.className='orders-method';
        row.append(cell);
      });
      const action=document.createElement('td');action.className='orders-row-action';const button=document.createElement('button');button.type='button';button.className='secondary';button.dataset.openDialog=id;button.textContent=supplier?'View and update order':'View order';action.append(button);row.append(action);
      row.hidden=!!query&&!row.textContent.toLocaleLowerCase().includes(query);if(!row.hidden)matches++;
      rows.append(row);modals.append(makeOrderModal(order,id));
    }
    const empty=node(`<tr data-table-empty hidden><td colspan="${supplier?7:6}">No orders match your search.</td></tr>`);empty.hidden=!query||matches>0;rows.append(empty);tbody.replaceChildren(rows);host.replaceChildren(modals);
    document.querySelector('[data-orders-empty]').hidden=orders.length>0;document.querySelector('[data-orders-table-wrap]').hidden=!orders.length;search.disabled=!orders.length;
    document.querySelectorAll('[data-orders-export]').forEach(button=>{button.disabled=!orders.length;});
  }

  function avatar(element,name,picture){
    element.replaceChildren();const url=safeUrl(picture);
    if(url){const image=document.createElement('img');image.src=url;image.alt='';image.className='profile-photo';element.append(image);}else{element.textContent=text(name).trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase()||'—';}
  }
  function renderAccount(account){
    currentAccount=account;
    document.querySelectorAll('[data-account-summary]').forEach(element=>{element.textContent=text(account?.email);});
    document.querySelectorAll('[data-billing-form]').forEach(form=>{setFormValues(form,{name:'',street:'',postcode:'',city:'',country:'',...(account?.billingAddress||{})});});
    document.querySelectorAll('[data-payment-summary]').forEach(element=>{const payment=account?.paymentMethod;element.textContent=payment?.last4?`${text(payment.brand)} ending in ${text(payment.last4)}`:'No payment method saved.';});
    document.querySelectorAll('[data-account-avatar]').forEach(element=>avatar(element,account?.name,account?.pictureUrl));
    window.StoffwendeBuyerUI?.setAccount(account);
    window.StoffwendeSupplierUI?.setAccount(account);
    checkoutFields();
  }
  function renderBusiness(business){
    const name=text(business?.name),locationText=[business?.city,business?.region].filter(Boolean).join(', ');
    document.querySelectorAll('[data-business-name]').forEach(element=>{element.textContent=name||'Business profile';});
    document.querySelectorAll('[data-business-location]').forEach(element=>{element.textContent=locationText;});
    document.querySelectorAll('[data-business-bio]').forEach(element=>{element.textContent=text(business?.bio);});
    document.querySelectorAll('[data-business-empty]').forEach(element=>{element.hidden=!!business;});
    document.querySelectorAll('[data-business-avatar]').forEach(element=>avatar(element,name,business?.pictureUrl));
    document.querySelectorAll('[data-business-form]').forEach(form=>setFormValues(form,{company:name,city:business?.city,bio:business?.bio,website:business?.website,inquiry_email:business?.inquiryEmail,phone:business?.phone}));
    document.querySelectorAll('[data-business-contact]').forEach(list=>{
      list.replaceChildren();
      for(const [title,value,kind] of [['Website',business?.website,'website'],['Inquiries',business?.inquiryEmail,'email'],['Phone',business?.phone,'phone']]){
        if(!value)continue;const group=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=title;
        let href=kind==='website'?safeUrl(value):kind==='email'?`mailto:${encodeURIComponent(text(value))}`:`tel:${text(value).replace(/[^\d+() -]/g,'')}`;
        if(href){const link=document.createElement('a');link.href=href;link.textContent=text(value);dd.append(link);}else dd.textContent=text(value);
        group.append(dt,dd);list.append(group);
      }
    });
    if(document.querySelector('[data-business-name]'))document.title=`${name||'Business profile'} — Stoffwende`;
    if(business?.id!=null)document.querySelectorAll('[data-listing-grid="workspace"],[data-listing-grid="profile"]').forEach(grid=>{grid.dataset.supplierId=text(business.id);});
    window.StoffwendeSupplierUI?.setBusiness(business);
  }
  function render(data){
    if(!data||typeof data!=='object'||Array.isArray(data))throw new TypeError('Pass a page-data object.');
    // Validate record collections before changing their current views.
    const bag=own(data,'bag')?normaliseBag(data.bag):undefined;
    const orders=own(data,'orders')?normaliseOrders(data.orders):undefined;
    if(own(data,'account'))renderAccount(data.account);
    if(own(data,'business'))renderBusiness(data.business);
    if(own(data,'checkout')){currentCheckout=data.checkout;checkoutFields();}
    if(bag!==undefined)renderBag(bag);
    if(bag==null&&own(data,'bagCount')){const count=number(data.bagCount,'Bag count');document.querySelectorAll('header .bag-button .count').forEach(element=>{element.textContent=text(count);});}
    if(orders!==undefined)renderOrders(orders);
    if(own(data,'listings')&&window.StoffwendeListings)window.StoffwendeListings.render(data.listings);
    notify();
  }
  document.addEventListener('input',event=>{const form=event.target.closest('[data-cart-edit]');if(form)syncCartForm(form);});
  document.addEventListener('stoffwende:billing-updated',event=>{
    currentAccount={...(currentAccount||{}),billingAddress:event.detail.address};
    currentCheckout={...(currentCheckout||{}),address:event.detail.address};
  });
  document.addEventListener('stoffwende:payment-method-updated',event=>{
    currentAccount={...(currentAccount||{}),paymentMethod:event.detail.paymentMethod};
    currentCheckout={...(currentCheckout||{}),paymentMethod:event.detail.paymentMethod};
  });
  let countRequest = 0;
  async function refreshBagCount() {
    if (!document.querySelector('header .bag-button .count')) return;
    const request = ++countRequest;
    try {
      const response = await fetch('/api/bag', { cache: 'no-store' });
      if (!response.ok) throw new Error('Bag request failed');
      const bag = await response.json();
      if (request === countRequest) render({ bagCount: bag.items.length });
    } catch (error) {
      console.error('Could not refresh the bag count.', error);
    }
  }
  window.addEventListener('pageshow', () => {
    if (!document.querySelector('[data-bag-title]')) refreshBagCount();
  });
  document.addEventListener('stoffwende:bag-saved', refreshBagCount);
  window.StoffwendePageData=Object.freeze({render});
  const initial=document.getElementById('page-data');
  render({bag:null,orders:[],account:null,business:null,...(initial?JSON.parse(initial.textContent):{})});
})();
