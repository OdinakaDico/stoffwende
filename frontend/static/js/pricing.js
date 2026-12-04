/* Display calculations for the frontend interface. */
(() => { 'use strict';
const euro = value => new Intl.NumberFormat('en-IE',{style:'currency',currency:'EUR'}).format(value);
const metres = value => `${Number(value.toFixed(2))} m`;
const sellerRegions = [
 'Baden-Württemberg', 'Bavaria', 'Berlin', 'Brandenburg', 'Bremen', 'Hamburg',
 'Hesse', 'Lower Saxony', 'Mecklenburg-Western Pomerania', 'North Rhine-Westphalia',
 'Rhineland-Palatinate', 'Saarland', 'Saxony', 'Saxony-Anhalt', 'Schleswig-Holstein',
 'Thuringia', 'Other regions',
];
const minimumForDelivery = fabric => fabric.deliveryMinimum ?? fabric.min;
const canDeliverQuantity = (fabric, quantity) => !!fabric.delivery && quantity >= minimumForDelivery(fabric);
const round = v => Math.round((v + Number.EPSILON) * 100) / 100;
function validQuantity(f,q){return Number.isFinite(q) && q >= f.min && q <= f.stock && Math.abs((q-f.min)/f.step - Math.round((q-f.min)/f.step)) < 0.000001;}
function suggestedQuantity(f,target,method){
 const needed=method==='delivery'?Math.max(target,minimumForDelivery(f)):target;
 return round(f.min+Math.max(0,Math.ceil((needed-f.min)/f.step-1e-9))*f.step);
}
function quote(f,q,method){
 if(!validQuantity(f,q)) return {ok:false,error:q>f.stock?'That exceeds the available quantity.':`Order at least ${metres(f.min)}, then in ${metres(f.step)} increments.`};
 if(!['pickup','delivery'].includes(method)||!f[method]) return {ok:false,error:`${method==='pickup'?'Pickup':'Delivery'} is not offered for this fabric.`};
 if(method==='delivery'&&!canDeliverQuantity(f,q)) return {ok:false,error:`Delivery starts at ${metres(minimumForDelivery(f))} for this fabric.${f.pickup?' Choose pickup for a smaller quantity.':''}`};
 const subtotal=round(q*f.price),shipping=method==='delivery'?f.shipping:0;
 return {ok:true,quantity:q,subtotal,shipping,total:round(subtotal+shipping)};
}

window.StoffwendePricing=Object.freeze({euro,metres,minimumForDelivery,validQuantity,suggestedQuantity,quote});
})();
