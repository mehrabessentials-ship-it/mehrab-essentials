import {deliverySettings} from './checkout.mjs';

const schema='https://schema.org/';
const quant=(minValue,maxValue)=>({'@type':'QuantitativeValue',minValue,maxValue,unitCode:'DAY'});
// Checkout's current default, city overrides, and free-order threshold are authoritative.
// Google does not support PK city-level DefinedRegion subdivisions. Publish a truthful
// nationwide maximum when fees differ, and exact fee when they are uniform.
export async function merchantShipping(db){
  const config=await deliverySettings(db);
  return (price,unstitched)=>{
    const threshold=Number(config.free_threshold||0);
    const cities=JSON.parse(config.city_fees||'{}');
    const rates=threshold&&price>=threshold?[0]:[Number(config.delivery_fee||0),...Object.values(cities).map(Number)];
    if(rates.some(n=>!Number.isFinite(n)||n<0))return undefined;
    const max=Math.max(...rates),min=Math.min(...rates);
    return {'@type':'OfferShippingDetails',shippingDestination:{'@type':'DefinedRegion',addressCountry:'PK'},
      shippingRate:{'@type':'MonetaryAmount',currency:'PKR',...(min===max?{value:max}:{maxValue:max})},
      deliveryTime:{'@type':'ShippingDeliveryTime',handlingTime:unstitched?quant(0,1):quant(4,4),transitTime:quant(1,5)}};
  };
}
export function merchantReturnPolicy(origin,organization=false){
  return {'@type':'MerchantReturnPolicy',applicableCountry:'PK',
    returnPolicyCategory:schema+'MerchantReturnFiniteReturnWindow',merchantReturnDays:7,
    returnMethod:schema+'ReturnByMail',
    ...(organization?{merchantReturnLink:origin+'/returns',itemDefectReturnFees:schema+'FreeReturn',
      customerRemorseReturnFees:schema+'ReturnFeesCustomerResponsibility'}:{})};
}
export function shippingCopy(details){
  if(!details)return 'Delivery fee confirmed at checkout.';
  const {value,maxValue}=details.shippingRate;
  const amount=value===0?'Free delivery for this item':value!==undefined?'Delivery: PKR '+value.toLocaleString('en-PK'):'Delivery: up to PKR '+maxValue.toLocaleString('en-PK')+' for one item';
  const h=details.deliveryTime.handlingTime;
  return amount+' · Dispatch '+(h.maxValue===1?'same or next working day':'after 4 working days (tailoring)')+'; courier delivery 1–5 working days depending on city. Final fee at checkout.';
}
