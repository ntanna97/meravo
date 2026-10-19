import { guessColumnMap, cleanRow, parsePriceCents, applyColumnMap } from "../../lib/import/fields.ts";
import assert from "node:assert/strict";
const shopify = ["Handle","Title","Body (HTML)","Vendor","Product Category","Type","Tags","Published","Option1 Name","Option1 Value","Variant SKU","Variant Price","Variant Compare At Price","Image Src"];
const m1 = guessColumnMap(shopify);
console.log("shopify", m1);
assert.equal(m1.name,"Title"); assert.equal(m1.price,"Variant Price"); assert.equal(m1.description,"Body (HTML)"); assert.equal(m1.category,"Type");
const amazon = ["item-name","item-description","listing-id","seller-sku","price","quantity","product-id"];
const m2 = guessColumnMap(amazon); console.log("amazon", m2);
assert.equal(m2.name,"item-name"); assert.equal(m2.price,"price"); assert.equal(m2.description,"item-description");
assert.equal(parsePriceCents("$1,299.50"),129950); assert.equal(parsePriceCents("28"),2800); assert.equal(parsePriceCents("abc"),undefined); assert.equal(parsePriceCents(""),null);
const r = cleanRow({name:"  Glow   Serum ", description:"<p>Hi &amp; <b>bye</b></p>", price:"oops"});
assert.ok(r.ok); if (r.ok){ assert.equal(r.product.name,"Glow Serum"); assert.equal(r.product.description,"Hi & bye"); assert.equal(r.product.price_cents,null); assert.equal(r.warnings.length,1);}
assert.equal(cleanRow({name:"  "}).ok,false);
assert.deepEqual(applyColumnMap([{Title:"A","Variant Price":"5"}], {name:"Title",price:"Variant Price"}), [{name:"A",price:"5"}]);
console.log("ALL FIELD TESTS PASSED");
