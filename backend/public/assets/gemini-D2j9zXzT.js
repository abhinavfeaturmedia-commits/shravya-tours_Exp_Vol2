import{F as D}from"./index-CLanrn7O.js";const f=async(i,e,a)=>{const n=(a==null?void 0:a.jsonMode)??(/return\s+only\s+(?:a\s+)?(?:valid\s+)?(?:raw\s+)?json/i.test(i)||/valid\s+json\s+(?:array|object)/i.test(i)),t=await D.aiComplete({prompt:i,imageBase64:e,model:a==null?void 0:a.model,jsonMode:n,timeoutMs:(a==null?void 0:a.timeoutMs)??35e3});if(!(t!=null&&t.text))throw new Error("AI service returned an empty response. Please check OpenRouter / Gemini configuration in Settings.");return t.text},v=i=>{if(!i)return null;let e=i.replace(/<think>[\s\S]*?<\/think>/gi,"").trim();e=e.replace(/```json/gi,"").replace(/```/g,"").trim();const a=e.indexOf("{"),n=e.indexOf("[");let t=-1,r=-1;a!==-1&&n!==-1?a<n?(t=a,r=e.lastIndexOf("}")):(t=n,r=e.lastIndexOf("]")):a!==-1?(t=a,r=e.lastIndexOf("}")):n!==-1&&(t=n,r=e.lastIndexOf("]")),t!==-1&&r!==-1&&r>t&&(e=e.substring(t,r+1)),e=e.replace(/,\s*([}\]])/g,"$1");try{return JSON.parse(e)}catch(s){const h=e.match(/\{[\s\S]*\}|\[[\s\S]*\]/);if(h)return JSON.parse(h[0].replace(/,\s*([}\]])/g,"$1"));throw s}},x=async(i,e,a,n,t)=>{let r;typeof i=="object"?r=i:r={destination:i,days:3,travelers:"2 Adults",startDate:"Upcoming",...t};const{destination:s,destinationsList:h,dayLocationMap:l,days:m,travelers:p,travelerCount:g,recommendedVehicle:S,startDate:A,tripStyle:I="Balanced Vacation",pace:C="Balanced",interests:k=[],specialRequests:E="",masterContext:d}=r;let T="";if(d){const o=[];if(d.hotelsByCity&&Object.keys(d.hotelsByCity).length>0){const y=Object.entries(d.hotelsByCity).map(([c,w])=>{const O=w.slice(0,6).map($=>`  * Hotel: "${$.name}" (ID: ${$.id}, ${$.stars||4}★, ₹${$.price||0}/night, Area: ${$.area||c})`).join(`
`);return`[Hotels in ${c}]
${O}`}).join(`

`);o.push(`AVAILABLE AGENCY MASTER HOTELS (Grouped by City - Strictly assign hotel stays in that day's scheduled city):
${y}`)}else if(d.hotels&&d.hotels.length>0){const y=d.hotels.slice(0,10).map(c=>`- Hotel: "${c.name}" (ID: ${c.id}, ${c.stars||4}★, ₹${c.price||0}/night, City/Area: ${c.city||c.area||s})`).join(`
`);o.push(`AVAILABLE AGENCY MASTER HOTELS:
${y}`)}if(d.transports&&d.transports.length>0){const y=d.transports.slice(0,6).map(c=>`- Vehicle: "${c.name}" (ID: ${c.id}, Capacity: ${c.capacity||4} Pax, Type: ${c.type||"SUV"}, Base: ₹${c.cost||0}/day)`).join(`
`);o.push(`AVAILABLE FLEET VEHICLES:
${y}`)}if(d.activities&&d.activities.length>0){const y=d.activities.slice(0,15).map(c=>`- Activity: "${c.name}" (ID: ${c.id}, ₹${c.cost||0}, ${c.duration||"2h"}, City: ${c.city||s}, Category: ${c.category||"Sightseeing"})`).join(`
`);o.push(`AVAILABLE MASTER SIGHTSEEING & ACTIVITIES:
${y}`)}d.masterPlanSummary&&o.push(`MASTER PLAN TEMPLATE REFERENCE:
${d.masterPlanSummary}`),o.length>0&&(T=`
========================================
AGENCY MASTER DATABASE INVENTORY
========================================
${o.join(`

`)}

INVENTORY USAGE DIRECTIVE:
If an item from the master inventory fits the itinerary, use its exact name, "masterId", and estimated cost. Otherwise, suggest premier authentic local experiences.
`)}let u="";l&&l.length>0?u=`
DAY-BY-DAY GEOGRAPHIC SCHEDULE & OVERNIGHT CITIES:
${l.map(o=>o.isTransitDay&&o.transitFrom&&o.transitTo?`Day ${o.day}: Transit Day from ${o.transitFrom} to ${o.transitTo} (Overnight in ${o.transitTo})`:`Day ${o.day}: City: ${o.city} (Overnight in ${o.city})`).join(`
`)}
`:h&&h.length>1&&(u=`
MULTI-DESTINATION ITINERARY ROUTE:
${h.map((o,y)=>`Leg ${y+1}: ${o.name} (${o.nights} Nights)`).join(" -> ")}
Please ensure that inter-destination travel, hotel check-outs, and scenic transfers are scheduled realistically on transit days.
`);const R=S?`RECOMMENDED VEHICLE: ${S} (Required for ${p} to ensure passenger comfort & luggage capacity)`:`RECOMMENDED VEHICLE: Sized appropriately for ${p}`,L=`
You are a World-Class Destination Management Company (DMC) Senior Tour Designer for SHRAWELLO Travel Hub.
Design an experiential, seamless, geographically sequenced, and luxury-grade ${m}-day itinerary for ${s}.

TRIP PARAMETERS:
- Travelers: ${p} (${g||""} total pax)
- ${R}
- Trip Dates: Starts on ${A} (${m} Days)
- Trip Style & Vibe: ${I}
- Travel Pace: ${C} (Relaxed: 1-2 curated highlights/day; Balanced: 2-3 highlights/day; Explorer: 3-4 highlights/day)
- Specific Interests: ${k.length>0?k.join(", "):"Iconic sights, authentic culinary gems, scenic photography & local culture"}
${E?`- Special Notes/Requests: "${E}"`:""}

${u}
${T}

EXPERT TOUR DESIGN & ROUTING PRINCIPLES:
1. STRICT CITY-SPECIFIC HOTEL MATCHING:
   - For every overnight stay, assign a hotel strictly in that day's scheduled city.
   - When switching cities (e.g. Srinagar to Gulmarg), include a Hotel Check-Out in the departing city, the inter-city scenic drive, and Hotel Check-In at the new city.
   - If master database has hotels for that city, select the best matching master hotel and include its "masterId".

2. VEHICLE SELECTION AS PER PASSENGER COUNT:
   - All airport transfers, inter-city drives, and local sightseeing must use the appropriate vehicle sized for ${p}.
   - Detail the vehicle in transport items (e.g., "Private AC Innova Crysta / Tempo Traveller with dedicated professional chauffeur, all toll taxes, parking & fuel included").

3. GEOGRAPHIC ROUTE SEQUENCING & DISTANCE REALISM:
   - Sequence activities in logical chronological order without backtracking:
     * Day 1 (Arrival): Airport pickup with driving distance/time -> Check-in & freshen up -> Gentle nearby evening attraction/sunset -> Dinner.
     * Transit Days: Morning breakfast -> Hotel check-out -> Scenic drive with en-route viewpoints & road distance/transit time (~X km / Y hours) -> Check-in at next destination -> Evening local stroll.
     * Excursion Days: Group morning and afternoon sights in the same geographical sector/valley.
     * Final Day (Departure): Relaxed breakfast -> Souvenir shopping -> Airport transfer scheduled with 2.5-3 hours domestic flight check-in buffer.
   - In transport descriptions and durations, explicitly include approximate driving distance (km) and transit duration (e.g., "Drive: ~52 km / 2.5 hrs via NH1A").
   - Include acclimatization and weather-appropriate reminders (e.g., Day 1 acclimatization in high-altitude regions like Ladakh/Kashmir).

4. MULTI-SERVICE GRANULARITY & REALISTIC COSTS:
   - Categorize each item strictly into:
     * "transport": Airport pickups, inter-city drives, scenic transfers, private cabs.
     * "hotel": Check-in and property relaxation on Day 1 or inter-city hotel switches.
     * "activity": Guided monuments, nature treks, boat cruises, heritage walks, culinary tours.
     * "guide": Monument escort or private local heritage guides.
     * "note": Essential local tips (dress codes, permits, altitude notes, photo points).
   - Provide realistic estimated Net Costs in INR (₹) for private tours, entry fees, and transfers.

5. INCLUSIONS & EXCLUSIONS:
   - Generate 5-7 specific inclusions and 5-7 specific exclusions tailored to this exact trip, vehicle, and activities.

OUTPUT FORMAT:
Return ONLY a valid JSON object matching this exact structure (no markdown fences, no leading/trailing commentary):
{
  "title": "A catchy, evocative luxury package title (e.g. 'Royal Kashmir Panorama: Srinagar Houseboats, Gulmarg Gondola & Pahalgam Valleys')",
  "highlights": ["3-4 bullet point key highlights of this holiday"],
  "included": [
    "0${m-1} Nights accommodation in verified properties as specified",
    "Daily buffet breakfast & dinner at hotels",
    "Private AC vehicle (${S||"Sized for group"}) for all airport transfers, inter-city drives and sightseeing",
    "Professional chauffeur, driver allowances, toll taxes, state permits and fuel",
    "Key sightseeing entry tickets & activities as per itinerary"
  ],
  "notIncluded": [
    "Airfare / Train tickets unless specified",
    "Lunches and personal dining expenses",
    "Optional adventure sports, pony rides and camera fees",
    "Personal expenses, laundry, room service and tips",
    "Any cost arising due to unforeseen weather disruptions or flight delays"
  ],
  "days": [
    {
      "day": 1,
      "title": "Evocative Theme (e.g. 'Arrival in Srinagar & Sunset Shikara on Dal Lake')",
      "notes": "Acclimatize at ease today. Keep warm layer handy for the evening lake breeze.",
      "items": [
        {
          "time": "10:30 AM",
          "type": "transport",
          "title": "Private Airport Welcome & Hotel Transfer (Srinagar)",
          "description": "Meet your private chauffeur at Srinagar International Airport with a warm welcome. Drive ~15 km (35 mins) to your deluxe property along the scenic Dal Lake boulevard.",
          "cost": 1500,
          "duration": "45 Mins",
          "masterId": ""
        },
        {
          "time": "01:00 PM",
          "type": "hotel",
          "title": "Hotel Check-In & Leisure Lunch (Srinagar)",
          "description": "Check in to your deluxe room in Srinagar. Relax, freshen up, and enjoy traditional Kashmiri cuisine at the property.",
          "cost": 5500,
          "duration": "2 Hours",
          "masterId": ""
        },
        {
          "time": "05:00 PM",
          "type": "activity",
          "title": "Romantic Sunset Shikara Cruise on Dal Lake",
          "description": "Glide over tranquil waters through floating lotus gardens and Char Chinar island as the golden hour illuminates Zabarwan hills.",
          "cost": 1200,
          "duration": "1.5 Hours",
          "masterId": ""
        }
      ]
    }
  ]
}
`;try{const o=await f(L);return v(o)}catch(o){throw console.error("Itinerary Generation Error:",o),o}},P=async i=>{const{dayNumber:e,destination:a,city:n=a,currentItems:t,promptInstruction:r,travelers:s="2 Guests",tripStyle:h="Curated",recommendedVehicle:l}=i,m=`
You are an expert travel designer for SHRAWELLO Travel Hub.
Redesign Day ${e} of an itinerary in ${n} (${a}) for ${s} (${h} style).

USER SPECIFIC REQUEST / MODIFICATION:
"${r}"

CURRENT ITEMS ON THIS DAY (FOR REFERENCE):
${JSON.stringify(t.map(g=>({title:g.title,type:g.type,time:g.time,description:g.description})))}

ROUTING & SEQUENCING PRINCIPLES:
- City: Stays and sights must strictly belong to ${n}.
- Logical Flow: Morning -> Afternoon -> Evening in geographic sequence without zig-zagging.
- Distance & Duration: State approximate driving distance (km) and drive times in transport items.
- Vehicle: ${l||"Private vehicle sized for group"}.

Create a refreshed, high-quality, geographically logical plan for Day ${e}.
Return ONLY a valid JSON object matching this structure:
{
  "day": ${e},
  "title": "New theme/title for this day",
  "notes": "Practical tip, distance note, or reminder for this day",
  "items": [
    {
      "time": "09:30 AM",
      "type": "activity",
      "title": "Clear descriptive title",
      "description": "Vivid 2-sentence description with highlights, distance/time context, and tips",
      "cost": 1500,
      "duration": "2.5 Hours"
    }
  ]
}
`,p=await f(m);return v(p)},M=async(i,e,a,n)=>{const t=`
You are a senior luxury travel copywriter. Polish and elevate this travel itinerary item into an evocative, irresistible brochure description.

Destination: ${n||"Destination"}
Item Type: ${a}
Current Title: "${i}"
Current Description: "${e||"Standard sightseeing"}"

Requirements:
- Keep the title clear, premium, and concise.
- Write a vivid, sensory 2-3 sentence description highlighting the unique experience, atmosphere, and what makes it unmissable.
- Return ONLY a JSON object:
{
  "title": "Polished Catchy Title",
  "description": "Evocative, descriptive copy..."
}
`,r=await f(t,void 0,{jsonMode:!0});return v(r)},H=async(i,e)=>{if(!i.length)return[];const a=`
You are a senior luxury travel copywriter. Polish ALL itinerary items for a single day into evocative, irresistible brochure copy.

Destination: ${e}

ITEMS TO POLISH:
${JSON.stringify(i.map(r=>({id:r.id,type:r.type,title:r.title,description:r.description||""})))}

Requirements:
- Preserve each item's exact "id".
- Make each "title" clear, premium, and concise.
- Write a vivid, sensory 2-sentence "description" for each item.
- Return ONLY a valid JSON array:
[
  { "id": "exact-item-id", "title": "Polished Title", "description": "Evocative description..." }
]
`,n=await f(a,void 0,{jsonMode:!0,timeoutMs:3e4}),t=v(n);return Array.isArray(t)?t:Array.isArray(t==null?void 0:t.items)?t.items:[]},G=async(i,e,a,n)=>{const t=(a||[]).slice(0,20).map(h=>`${h.type.toUpperCase()}: ${h.title}`).join(", "),r=`
You are a travel contracting specialist for SHRAWELLO Travel Hub.
Generate a comprehensive list of "Included" and "Not Included" package terms for a ${e}-day trip to ${i} (${n||"Custom Tour"}).

PLANNED ITINERARY ITEMS:
${t||"Standard private holiday package"}

Return ONLY a valid JSON object:
{
  "included": [
    "0${e-1} Nights accommodation in verified deluxe properties",
    "Daily buffet breakfast at all hotels",
    "All inter-city transfers and local sightseeing in private AC vehicle",
    "Driver allowances, toll taxes, state permits and fuel charges",
    "Entry tickets & experiences as outlined in the day-by-day plan"
  ],
  "notIncluded": [
    "Airfare / Train tickets unless explicitly mentioned",
    "Meals other than specified (Lunch & Personal dinners)",
    "Monument camera fees & personal guide services where optional",
    "Early check-in and late check-out charges",
    "Personal expenses such as laundry, room service, telephone calls & tips",
    "Any cost arising due to unforeseen weather disruptions or flight delays"
  ]
}
`,s=await f(r);return v(s)},q=async(i,e,a)=>{let n;typeof i=="object"?n=i:n={destination:i,days:3,highlights:a};const{destination:t,days:r,travelers:s="All Travelers",tripStyle:h="Curated Holiday",included:l=[],notIncluded:m=[],items:p=[],destinationsList:g=[],vehicleName:S}=n,A=p.filter(u=>u.type==="activity").map(u=>u.title).slice(0,10).join(", "),I=p.filter(u=>u.type==="hotel").map(u=>u.title).slice(0,6).join(", "),C=g.length>1?g.map(u=>`${u.name} (${u.nights}N)`).join(" -> "):t,k=l.length>0?l.map(u=>`- Included: ${u}`).join(`
`):"- Standard hotel and transport inclusions",E=m.length>0?m.map(u=>`- Excluded: ${u}`).join(`
`):"- Personal expenses, airfare",d=`
You are a senior tour manager and destination specialist for SHRAWELLO Travel Hub.
Create 5 to 7 essential, reassuring, and practical FAQs for travelers booking this specific holiday package.

PACKAGE DETAILS:
- Route & Destination: ${C} (${r} Days)
- Travelers Group: ${s}
- Style: ${h}
- Vehicle Assigned: ${S||"Dedicated Private AC Tourist Vehicle"}
- Scheduled Highlights & Sightseeing: ${A||"Full guided sightseeing as per plan"}
- Scheduled Stays: ${I||"Verified star-rated partner properties"}

PACKAGE TERMS & CONDITIONS:
${k}

PACKAGE EXCLUSIONS:
${E}

FAQ CREATION REQUIREMENTS:
Generate FAQs that directly address questions travelers have about THIS specific trip:
1. TRANSPORT & VEHICLE: Address the specific vehicle provided for ${s}, driver allowance, luggage capacity, and hill/AC policy.
2. HOTELS & ROOM SHARING: Clarify check-in/out times, room category, and breakfast/dinner arrangements.
3. INCLUSIONS CLARIFICATION: Confirm what key entry tickets / boat rides / permits are already covered in the package cost.
4. EXCLUSIONS & ON-GROUND EXPENSES: Clarify what is on direct payment (e.g. lunch, optional snow activities/pony rides, camera fees).
5. DESTINATION PREPARATION: Specific clothing/packing tips, altitude sickness / weather precautions, and mandatory ID proofs needed for ${t}.

Return ONLY a valid JSON array of FAQ objects:
[
  {
    "q": "What type of vehicle is provided for our trip?",
    "a": "Clear, reassuring answer mentioning the private AC vehicle, driver allowances, state permits, and fuel included..."
  },
  {
    "q": "Are entry tickets and activities included in the package?",
    "a": "Detailed answer matching the package inclusions..."
  }
]
`,T=await f(d);return v(T)},V=async(i,e,a)=>{const n=`
    You are a professional digital marketer for a travel agency.
    Write creative content for a ${e} campaign.
    
    Topic: ${i}
    Tone: ${a}

    Return ONLY JSON:
    {
        "subject": "Catchy Subject Line (if Email)",
        "content": "The main message body...",
        "hashtags": "#travel #deals (if social)"
    }
    `;try{const t=await f(n);return v(t)}catch(t){throw console.error("Marketing Gen Failed",t),t}},F=async i=>{const e=`
    Analyze this invoice/receipt image and extract the following details:
    1. Total Amount (numeric only)
    2. Vendor/Company Name
    3. Invoice Number / Reference ID (if any)
    4. Description of service (short summary)

    Return ONLY a JSON object:
    {
        "amount": 10500,
        "vendor": "Taj Hotels",
        "reference": "INV-998877",
        "description": "Hotel Booking for Goa Group"
    }
    `;try{const a=await f(e,i);return v(a)}catch(a){throw console.error("Invoice Parsing Failed",a),a}},B=async(i,e)=>{const a=i.map(t=>({...t,staffName:e[t.staffId]||`Staff #${t.staffId}`})),n=`
    You are a professional marketing coordinator for SHRAWELLO Travel Hub.
    Below is a JSON list of marketing logs submitted by the team for the past week:
    
    ${JSON.stringify(a)}
    
    Summarize these logs into a clean, professional, and inspiring weekly standup update.
    The update should be formatted in Markdown (using bullet points and bold highlights).
    Structure the update into these sections:
    1. 📈 **Overall Performance & Momentum**: Briefly highlight total outreach (emails, DMs, calls), total spend, total leads generated, average CPL (Cost per Lead), and revenue generated.
    2. 📢 **Marketing Activities (Paid & Organic)**: Bullet points summarizing outreach, nurturing, and Meta Ads tests/creative updates from different staff members.
    3. 💡 **Key Learnings & Experiment Insights**: What worked, what failed, and key lessons logged.
    4. 🎯 **Next Steps**: Based on the logs, recommend next steps (e.g. scale what works, fix high CPL ads).

    Ensure it's concise, professional, and ready to share on Slack/WhatsApp. Do not output JSON, return the raw markdown string directly.
    `;try{return await f(n)}catch(t){throw console.error("Weekly Standup Summary Failed",t),t}},j=[{id:"openrouter/free",name:"🌟 OpenRouter Dynamic Free Router (Auto Load-Balance & Failover)",provider:"OpenRouter"},{id:"nvidia/nemotron-3-ultra-550b-a55b:free",name:"🧠 NVIDIA Nemotron 3 Ultra 550B (1M Context, Frontier Reasoning)",provider:"NVIDIA"},{id:"google/gemma-4-26b-a4b-it:free",name:"⚡ Google Gemma 4 26B MoE (Fast & High Intelligence)",provider:"Google DeepMind"},{id:"google/gemma-4-31b-it:free",name:"✍️ Google Gemma 4 31B (Creative Proposals & Marketing Copy)",provider:"Google DeepMind"},{id:"nvidia/nemotron-3.5-super-vl:free",name:"👁️ NVIDIA Nemotron 3.5 Super VL (Vision & Document/PDF Parsing)",provider:"NVIDIA"},{id:"nvidia/nemotron-3.5-lightning:free",name:"🚀 NVIDIA Nemotron 3.5 Lightning (Ultra-Fast 1M Context)",provider:"NVIDIA"},{id:"recursive/flint-v1.0:free",name:"🎯 Recursive Flint (Precision Agent & Strict JSON Schema)",provider:"Recursive"},{id:"thinkingmachines/inkling:free",name:"🌐 Thinking Machines Inkling 975B (Deep Consultation & Logic)",provider:"Thinking Machines"},{id:"dots-studio/dots-3-note-preview:free",name:"📋 Dots 3 Note (Voucher & Rate Card Summarization)",provider:"Dots Studio"},{id:"liquid/lfm-2.5-2.6b:free",name:"⏱️ LiquidAI LFM 2.6B (Instant Intent & Destination Extraction)",provider:"Liquid AI"},{id:"smart-logic-engine",name:"⚙️ Instant Smart Reasoning Engine (Offline Travel Logic)",provider:"Deterministic AI"}],N=(i,e,a,n,t)=>{const r=(i||"").toLowerCase(),s=(a||"").toLowerCase(),h=(n||"").toLowerCase(),l=r.includes("kashmir")||r.includes("himachal")||r.includes("swiss")||s.includes("cold")||s.includes("chilly")||s.includes("rain"),m=r.includes("bali")||r.includes("goa")||r.includes("kerala")||r.includes("maldives")||r.includes("beach")||s.includes("sunny")||s.includes("warm"),p=h.includes("trek")||h.includes("intense")||h.includes("hiking")||h.includes("adventure"),g=Math.min(e,7),S=Math.max(2,Math.min(Math.ceil(e/2),4)),A=Math.min(e+1,8),I=[{name:m?"Breathable linen shirts / tees":"Comfortable t-shirts",qty:String(g),checked:!1},{name:l?"Warm trousers / fleece-lined pants":"Comfortable trousers / shorts",qty:String(S),checked:!1},{name:"Underwear & socks",qty:String(A),checked:!1},{name:"Sleepwear / Loungewear",qty:"2",checked:!1}];l&&I.push({name:"Heavy Fleece / Down Jacket",qty:"1",checked:!1},{name:"Thermal Innerwear Sets",qty:"2",checked:!1},{name:"Woolen Beanie & Gloves",qty:"1 set",checked:!1}),m&&I.push({name:"Quick-dry Swimwear & Beach Coverups",qty:"2 sets",checked:!1},{name:"UV Protection Sunglasses",qty:"1 pair",checked:!1},{name:"Sun Hat / Visor",qty:"1",checked:!1});const C=[{name:"Travel Toothbrush & Paste",qty:"1 set",checked:!1},{name:"Shampoo & Body Wash Sachet",qty:"1 bottle",checked:!1},{name:"Deodorant / Perfume Spray",qty:"1",checked:!1},{name:m?"Sunscreen Broad Spectrum SPF50+":"Moisturizer / Lip Balm",qty:"1 bottle",checked:!1}],k=[{name:"Passport / Government ID original & copies",qty:"1 set",checked:!1},{name:"Flight Tickets & Hotel Vouchers (Printed/PDF)",qty:"1 file",checked:!1},{name:"Credit/Debit Cards & Local Cash",qty:"As needed",checked:!1},{name:"Travel Insurance Card / Policy copy",qty:"1",checked:!1}],E=[{name:"Smartphone & Fast Charger",qty:"1 set",checked:!1},{name:"Power Bank (10,000mAh+)",qty:"1",checked:!1},{name:"Universal Travel Plug Adapter",qty:"1",checked:!1}],d=[];return p?d.push({name:"Ankle-Support Trekking Boots",qty:"1 pair",checked:!1},{name:"Hydration Flask / Insulated Bottle",qty:"1 L",checked:!1},{name:"First Aid & Bandage Kit",qty:"1 pouch",checked:!1},{name:"Electrolyte Packets & Energy Bars",qty:"5 packs",checked:!1}):d.push({name:"Comfortable Walking Sneakers / Sandals",qty:"1 pair",checked:!1},{name:"Compact Daypack Backpack",qty:"1",checked:!1}),{reasoning:`Reasoning Logic (${e} Days in ${i}): Calculated ${g} tops and ${S} pants based on a ${e}-day duration rule. ${l?"Detected cold/chilly alpine climate — added thermal innerwear, down jacket, and woolen gear.":m?"Detected tropical/coastal climate — prioritized UV SPF50+, quick-dry swimwear, and breathable fabrics.":"Selected versatile smart casual wardrobe for mild climate."} ${p?"Included trekking boots, hydration flask, and emergency first aid for active terrain.":""}`,modelUsed:"Smart Reasoning Logic Engine",items:[{category:"Clothing",items:I},{category:"Toiletries",items:C},{category:"Documents & Money",items:k},{category:"Electronics",items:E},{category:p?"Outdoor & Trekking Gear":"Essentials & Meds",items:d}]}},U=async(i,e,a,n,t,r="meta-llama/llama-3.3-70b-instruct:free")=>{if(r==="smart-logic-engine")return N(i,e,a,n);try{const s=await D.aiPackingChecklist({destination:i,days:e,weather:a,activityLevel:n,category:t,model:r}),h=(s==null?void 0:s.text)||"",l=v(h);return l&&Array.isArray(l)?{reasoning:`AI Reasoning (${e} Days in ${i}): Curated ${e}-day packing checklist for ${a} weather and ${n} activities.`,modelUsed:(s==null?void 0:s.model)||r,items:l}:l&&l.items&&Array.isArray(l.items)?{reasoning:l.reasoning||`AI Reasoning (${e} Days in ${i}): Customized items for ${a} and ${n}.`,modelUsed:(s==null?void 0:s.model)||r,items:l.items}:N(i,e,a,n,t)}catch(s){return console.warn("AI packing checklist proxy failed, falling back to Smart Reasoning Engine:",s),N(i,e,a,n)}};export{j as O,P as a,M as b,G as c,q as d,V as e,F as f,x as g,B as h,U as i,H as p,v as r};
