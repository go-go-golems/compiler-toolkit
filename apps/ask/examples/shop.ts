// shop.ts — a small shop: twelve products, 150 reviews, and functions that read a review as a language model would.
// The answers are written down here, one line for each review, so that examples and measurements need no model. They
// arrive after a pause like that of a real call.
import { ask } from '../src/index.ts';
import type { Call, Database, FunctionOptions, Value } from '../src/index.ts';

const PRODUCTS: [name: string, category: string, price: number][] = [
  ['Pour-over kettle', 'kitchen', 59], ['Rain jacket', 'clothing', 89], ['Desk lamp', 'home', 39], ['Headphones', 'audio', 149],
  ['Kids’ bike', 'outdoor', 129], ['Yoga mat', 'sport', 25], ['Robot vacuum', 'home', 279], ['Backpack', 'travel', 69],
  ['Espresso grinder', 'kitchen', 119], ['Board game', 'toys', 35], ['Down pillow', 'home', 45], ['Trail shoes', 'sport', 99],
];
export const products = PRODUCTS.map(([name, category, price], i) => ({ id: i + 1, name, category, price }));

// product | stars | day in 2026 | angry | topic | urgency from 0 to 3 | summary | the review
const LINES = `
1|5|12-14|n|quality|0|Pours slowly, exactly as hoped|The spout is so precise that I stopped spilling on the counter. Best thing in my kitchen this year.
1|1|12-12|y|quality|2|Rust after three weeks|Three weeks. THREE WEEKS and there is rust inside a kettle that costs sixty euros. Do you test anything?
1|4|12-09|n|quality|0|Lovely, handle gets warm|Lovely kettle, heats fast. The handle gets a bit warm after the second boil.
1|2|12-03|n|delivery|1|Box crushed, small dent|The box was crushed on one side. The kettle itself has a small dent near the base, but it works.
1|5|11-28|n|price|0|Bought a second one in the sale|Got it for 41 in the sale, then went back and bought one for my sister.
1|1|11-21|y|support|3|No answer about a leaking kettle|Water drips onto the heating plate and I wrote to you four times. Four. Nobody answers. This is dangerous and I am furious.
1|3|11-17|n|quality|0|Good kettle, loud whistle|Does what it should. The whistle could wake the whole street though.
1|4|11-08|n|fit|0|Smaller than expected|Holds two cups, not three. For one person it is perfect.
1|2|10-30|y|price|1|Cheaper a day later|I paid full price on Monday and on Tuesday it was 30 percent off. Thanks for nothing.
1|5|10-22|n|quality|0|Like new after a year|Second winter with this kettle and it still looks new. Descale it once a month and you are fine.
1|4|10-11|n|setup|0|Thermometer needs patience|Took me a while to read the thermometer in the lid. Now I would not want to be without it.
1|1|10-02|y|quality|3|Handle broke with boiling water|The handle came off while I was pouring. Boiling water, everywhere, and my daughter was standing next to me. Take this off the market!
1|3|09-19|n|delivery|0|Slow delivery, good kettle|Eleven days to arrive. Nothing wrong with it otherwise.
2|5|12-16|n|quality|0|Dry after two hours of rain|Walked the dog through two hours of proper rain and my shirt was dry. What more can I say.
2|1|12-15|y|quality|2|Not waterproof at all|"Waterproof". I was soaked to the skin after ten minutes. What a joke. I want my money back.
2|3|12-11|n|fit|1|Sleeves too long|Nice colour, but the sleeves cover my hands completely. I would like to swap it for a size down.
2|4|12-05|n|fit|0|Order a size up|If you want to wear a sweater below, order a size up. Otherwise great.
2|2|11-29|y|delivery|2|Wrong colour, twice|Ordered green, got orange. Sent it back, got orange again. Are you doing this on purpose?
2|5|11-25|n|price|0|Worth every cent|Not cheap, but my last jacket cost half and lasted one autumn.
2|4|11-19|n|quality|0|Good jacket, stiff zip|The zip needed a week to loosen up. Since then nothing to complain about.
2|2|11-10|n|quality|1|Pocket seam opened|The seam of the left pocket opened after a month. I can sew it, but I should not have to.
2|1|11-04|y|support|3|Refund promised five weeks ago|You promised the refund on the first of October. It is November. I have called nine times and I am done being polite.
2|5|10-27|n|fit|0|Fits a tall person|For once a jacket that does not end above my belt. Thank you from a tall person.
2|3|10-16|n|quality|0|Fine for drizzle|Fine for drizzle and wind. In a storm I would take something heavier.
2|4|10-07|n|delivery|0|Arrived a day early|Arrived a day before it was promised and looks like the photo.
2|2|09-24|n|fit|1|Hood slides over the eyes|The hood slides over my eyes as soon as I look down. On a bike that is not good.
3|5|12-13|n|quality|0|Warm light, no flicker|Warm light, does not flicker on video calls, and the arm stays where I put it.
3|1|12-10|y|quality|2|Dead after nine days|Nine days and it is dead. New bulb, other socket, nothing. What kind of rubbish is this?
3|4|12-04|n|setup|0|Easy to put together|Two screws and done. The manual shows the wrong base, which confused me for a minute.
3|2|11-27|n|quality|1|Arm sinks slowly|The arm sinks during the evening. By ten it shines on my keyboard instead of my book.
3|3|11-23|n|price|0|Okay for the price|It is a lamp. For 39 you cannot expect much more.
3|4|11-16|n|price|0|Cheaper and better|Cheaper than the one it replaces, and better. I am suspicious.
3|5|11-14|n|support|0|Longer cable within two days|The cable was too short, I asked, and two days later a longer one was in the mail. Great people.
3|1|11-06|y|quality|3|Sparks from the plug|There were SPARKS coming out of the plug! I pulled the fuse. If the house had burned down, who would have paid for that?
3|4|10-29|n|quality|0|Good light for drawing|I draw at night and the colours look right under it. The switch is a little hard to find in the dark.
3|2|10-18|y|delivery|1|Thrown over the fence|Your driver threw the parcel over the fence. A lamp. Made of glass. I heard it land.
3|5|10-09|n|quality|0|The cat likes it too|The cat sleeps under it because the head gets warm. Two happy users.
3|3|09-28|n|fit|0|Base needs a lot of room|Good light, but the base takes up a third of my small desk.
3|1|09-15|y|support|2|Asked for photos again|For the third time somebody asks me for photos of the broken base. Read your own emails!
4|5|12-17|n|quality|0|The office went silent|Put them on in an open office and the world was gone. I actually finished something today.
4|2|12-16|n|quality|1|Left side quieter|The left side is a little quieter than the right. I can hear it in every song with a piano.
4|1|12-08|y|support|2|Warranty refused|Eight months old, left speaker dead, and you tell me that sweat is "misuse"? They are headphones! People wear them on their heads!
4|4|12-06|n|fit|0|Comfortable for hours|Comfortable for a whole flight. With glasses it presses a bit after three hours.
4|3|12-01|n|setup|1|Forgets one of two devices|Pairing with the phone works. With phone and laptop together it forgets one of them every morning.
4|5|11-24|n|price|0|Half the price of the big brand|Half the price of the famous ones and I could not tell them apart in the shop.
4|2|11-20|y|setup|1|App wants my location|Why does an app for headphones need my location and my contacts? No. Just no. That is outrageous.
4|4|11-12|n|quality|0|Battery lasts a week|I charge them on Sunday and they last until Sunday.
4|1|11-02|y|delivery|2|The box was empty|The box was EMPTY. I paid 149 for an empty box, and the delivery service says it weighed enough.
4|3|10-24|n|quality|0|Good sound, weak microphone|Music sounds great. On calls people ask me whether I am sitting in a bathroom.
4|5|10-14|n|quality|0|Best present ever|My husband has not heard me once since his birthday. Best present ever.
4|2|10-05|n|fit|1|Too tight|They press so hard that I get a headache after half an hour. Returning them.
4|4|09-21|n|support|0|Quick help with a reset|Stopped charging after an update. Support told me how to reset them, five minutes, done.
5|1|12-17|y|delivery|3|Not here before Christmas|"Guaranteed before Christmas." Now it says January 8. What do I put under the tree, a printout?
5|5|12-15|n|quality|0|First ride on her own|She got on, wobbled, and rode off. I cried a little. Great bike.
5|1|12-13|y|quality|3|Brake failed on a hill|The brake cable snapped on a hill with my six year old on it. He is fine. I am not. You will hear from my lawyer.
5|3|12-07|n|setup|0|An evening to assemble|"Fifteen minutes" to assemble. It took me an evening and a video from a stranger.
5|4|12-02|n|fit|0|Grows with the child|The saddle goes low enough now and high enough for two more years, I think.
5|2|11-26|y|delivery|2|Pedals missing on the birthday|Opened it the night before the birthday. No pedals. NO PEDALS. Do you know what that morning was like?
5|5|11-18|n|price|0|Lightest below 150|We compared six bikes. This was not the cheapest, but the lightest below 150.
5|3|11-11|n|quality|1|Paint comes off|The paint comes off where the lock touches the frame. After two weeks.
5|4|11-01|n|support|0|Bell replaced for free|The bell was broken, a new one came for free. My son now rings it all day. Thanks, I guess.
5|1|10-26|y|support|2|Spare wheel never came|The wheel you promised in September is still not here, and the holidays are over. My kid asks every day. Every. Day.
5|2|10-19|n|quality|1|Chain jumps off|The chain jumps off about once a week. I can fix it, a child cannot.
5|5|10-08|n|quality|0|Survived a whole summer|It was left in the rain, dropped, painted with chalk and ridden into a pond. Still rides.
5|4|09-26|n|setup|0|Clear manual|The manual has pictures that actually help. Twenty minutes with a coffee in between.
6|1|12-17|y|quality|1|Colour rubs off|My white trousers are purple now. Purple! From a mat!
6|5|12-11|n|quality|0|Does not slip|First mat that does not slide away when I sweat.
6|2|12-10|n|quality|1|Smells of rubber|It still smells of rubber after two weeks on the balcony. My neighbours noticed.
6|4|12-01|n|fit|0|Long enough|I am 1.95 and my feet are finally on the mat.
6|3|11-22|n|price|0|Average mat, average price|Nothing special. It is flat and it is purple.
6|1|11-16|y|delivery|1|Folded instead of rolled|Somebody FOLDED it into a box. It has a ridge right in the middle that will never go away. Who does that?
6|5|11-07|n|quality|0|Good for old knees|Thick enough for my old knees. My back says thanks.
6|4|10-28|n|quality|0|Easy to clean|A wet cloth and it is clean again, even after the toddler had yoghurt on it.
6|2|10-17|y|quality|1|Falls apart|Crumbs of foam all over my living room after a month. This is a mat, not a cake!
6|3|10-06|n|fit|0|Too thin for tiles|On carpet it is fine, on tiles I feel every joint.
6|5|09-30|n|delivery|0|There the next morning|Ordered at noon, used it the next morning. Could not believe it.
6|4|09-17|n|price|0|Good for beginners|Good for beginners who do not want to spend a fortune before they know whether they like it.
7|2|12-17|y|quality|1|Sings at two in the morning|It plays a MELODY when it is done. At two in the morning. There is no way to turn that off. I hate it.
7|5|12-16|n|quality|0|Two dogs, clean floor|Two dogs, and for the first time in years I can walk barefoot.
7|1|12-14|y|setup|2|Cannot connect|It has been talking to me for TWO HOURS. "Connecting to network." No you are not. I want to throw it out of the window.
7|3|12-12|n|quality|0|Good, but eats socks|Cleans well. It has eaten three socks and a phone cable so far.
7|2|12-05|n|support|1|Waiting for a wheel|The left wheel blocks. Support is friendly, but the spare part has been "on its way" for two weeks.
7|4|11-30|n|setup|0|Map right at the third try|The map was wrong twice, the third one is perfect. It now knows our kitchen better than I do.
7|1|11-27|y|price|2|Subscription for the map|So the map costs 4.99 a month? After I paid 279 for the machine? That is robbery and you know it.
7|5|11-15|n|quality|0|Quiet enough for a nap|I can nap while it runs. So can the baby.
7|2|11-09|y|quality|2|Drove down the stairs|It drove straight down the stairs. "Cliff sensor", my foot. It is in three pieces.
7|4|10-31|n|price|0|Paid for itself|Paid for itself after two months if I count my own time.
7|3|10-21|n|quality|0|Corners stay dirty|The middle of the room is spotless, the corners are not. That is geometry, I suppose.
7|5|10-13|n|support|0|Replaced without questions|It stopped turning, I sent a video, and the new one was there on Friday.
7|1|10-03|y|support|3|Battery smoked while charging|The battery started smoking while charging and your hotline put me on hold for fifty minutes. FIFTY. With a smoking battery in my hall.
7|4|09-22|n|quality|0|Climbs thick carpet|I doubted that it could climb our carpet. It can.
8|2|12-13|n|delivery|1|Left at the wrong door|The parcel was left at number 14. I live at number 41. The neighbour is nice, luckily.
8|5|12-09|n|quality|0|Three continents, no scratch|Three continents, two missed flights, one backpack. Not a scratch.
8|2|12-07|n|quality|1|Zip gets stuck|The main zip gets stuck on the lining every single time.
8|4|11-28|n|fit|0|Fits under the seat|Fits under the seat in front, even full. The laptop pocket is tight for 16 inches.
8|1|11-24|y|quality|2|Strap tore at the airport|The strap tore at the airport. I carried 14 kilos in my arms to gate 52. Never again.
8|3|11-13|n|quality|0|Practical, not pretty|It looks like a school bag, but everything has its place.
8|5|11-05|n|price|0|Good bag for the money|My colleague paid three times as much for one with fewer pockets.
8|4|10-25|n|delivery|0|Delivered to a hotel|I was travelling and they sent it to my hotel. It worked.
8|2|10-15|y|support|1|Return refused by one day|You say 30 days return, I send it back on day 29, and now you tell me the parcel has to ARRIVE by day 30? Are you serious?
8|5|10-04|n|fit|0|No back pain|First bag in years that does not hurt after an hour.
8|3|09-27|n|quality|1|Lets some rain in|A bit of rain and my notebook was wavy. The page says water resistant, so I guess that is on me.
8|4|09-16|n|quality|0|A hidden pocket for keys|There is a tiny pocket for keys that I found after a month. I love it.
9|4|12-17|n|quality|0|A gift that worked|Gave it to my father, who says he does not need anything. He uses it three times a day.
9|5|12-15|n|quality|0|Better than the café|My espresso is now better than the one downstairs, and I told them so.
9|3|12-08|n|quality|0|Good grind, very loud|Grinds evenly, but I cannot use it before eight without waking everybody.
9|1|12-06|y|quality|2|Metal in the coffee|Metal shavings in my coffee. METAL. I drank that for a week. This is disgusting.
9|4|11-29|n|setup|0|Setting takes half a bag|It took me half a bag of beans to find the right setting. Worth it.
9|2|11-20|n|quality|1|Coffee lands beside it|Half of the coffee lands next to the machine because of static.
9|5|11-11|n|support|0|Spare burrs without trouble|I needed new burrs after two years. Ordered, delivered, installed, happy.
9|1|11-03|y|delivery|2|Third broken delivery|The third one. The THIRD one that arrives in pieces. Put some paper in the box, it is not rocket science!
9|4|10-23|n|price|0|Expensive, but solid|Costs more than my coffee machine, but it is made of metal and will outlive me.
9|3|10-12|n|fit|0|Too tall for the cupboard|Does not fit under our wall units. Measure first.
9|2|10-01|y|price|1|Price rose in the basket|It was 99 when I put it in the basket and 119 when I paid. That is a dirty trick.
9|5|09-23|n|quality|0|Same taste every morning|Same setting, same taste, every morning. I do not need anything else from life.
10|5|12-17|n|quality|0|Played until two at night|We wanted to play one round. We stopped at two in the morning.
10|4|12-15|n|delivery|0|In time for the holidays|Arrived in time, wrapped nicely, and nobody has found it yet.
10|4|12-12|n|setup|0|Read the rules twice|The rules make sense when you read them twice. After that it takes five minutes to explain.
10|2|12-03|n|quality|1|Two ships missing|Two ships are missing. We used coins instead, which worked, but still.
10|1|11-30|y|delivery|2|Too late for the party|Ordered in October, promised in three days, arrived in December. The party was in November. Thank you SO much.
10|3|11-19|n|quality|0|Better with four|With two players it drags on. With four it is great.
10|5|11-10|n|price|0|Cheaper than the cinema|Cheaper than one evening at the cinema and we have had ten out of it.
10|4|10-29|n|quality|0|Beautiful board|The board is so pretty that my wife wants to frame it.
10|2|10-20|n|quality|0|Dice favour the brother|The dice roll sixes all the time, but only for my brother. I demand an explanation.
10|5|10-10|n|fit|0|Fits in a bag|Small box, fits in a bag, saved two train rides.
10|1|09-29|y|support|1|Told to read a missing manual|I ask about a missing page and you answer "please read the manual". The manual is what is MISSING. Unbelievable.
11|4|12-17|n|price|0|Four for the price of three|Waited for the four for three offer. Patience pays.
11|5|12-14|n|quality|0|Slept well|I slept. That is the review.
11|2|12-09|n|fit|1|Too high for side sleepers|Too high for me. I wake up with a stiff neck.
11|1|12-02|y|quality|1|Feathers everywhere|Every morning it looks as if somebody had plucked a goose in my bed. For 45! Shame on you.
11|4|11-25|n|quality|0|Soft after a wash|A little hard at first, soft after one wash.
11|3|11-17|n|price|0|Good pillow, high price|Good pillow, but 45 for one is a lot. We needed four.
11|5|11-08|n|support|0|Exchanged for the flat one|They let me try both heights and exchange one. Very kind.
11|2|10-30|y|delivery|1|Arrived wet|It arrived WET. A wet pillow in a wet box. And then you ask me to rate the packaging?
11|4|10-21|n|quality|0|Stays cool|Stays cool in summer, which was the reason why I bought it.
11|3|10-11|n|quality|0|Went flat after a month|It went flat after a month. Shaking helps, for a night.
11|5|09-25|n|quality|0|My mother took it home|My mother visited, slept on it and took it home. I am ordering another one.
11|1|09-18|y|support|2|Charged twice|You charged me twice and now I should wait "up to 30 days" to get my own money back? Thieves.
12|5|12-16|n|quality|0|Grip on wet stone|Ran over wet stones as if they were dry. My knees are impressed.
12|1|12-13|y|quality|2|Sole came off mid-run|The sole came off eleven kilometres from the car. I walked back in a sock. IN A SOCK. In December.
12|4|12-11|n|fit|0|Wide enough|Finally shoes for wide feet that do not look like boats.
12|3|12-04|n|fit|0|Run a size small|They run a full size small. Once swapped, fine.
12|4|11-26|n|quality|0|Light and quick|Very light. I would not take them on a three day hike, but for the hour after work they are perfect.
12|2|11-18|n|quality|1|Worn out after 200 km|Profile gone after 200 kilometres. I had hoped for 500.
12|5|11-09|n|delivery|0|Easy to try two sizes|Ordered two sizes, sent one back, money was there three days later. That is how it should be.
12|1|10-31|y|fit|1|Blisters, and no return|Blisters from the first step, and the return was refused because the shoes are "worn". How should I know without wearing them?!
12|4|10-22|n|price|0|Last year’s colour, half price|Took last year’s colour for half the price. My feet cannot see it.
12|3|10-12|n|quality|0|Dry slowly|Good shoes, but once they are wet they stay wet until the next day.
12|5|10-01|n|quality|0|Third pair of the same|Third pair of the same model. Please never change it.
12|2|09-20|y|support|2|Discount code refused|Your own code from your own newsletter, "not valid". I wrote, no answer, and now the sale is over. You must be kidding me.
`.trim().split('\n').map(l => l.split('|'));

export interface Label { readonly angry: boolean; readonly topic: string; readonly urgency: number; readonly summary: string; readonly reply: string }
const REPLIES: Record<string, string> = {
  quality: 'We are sorry. That should not happen, and we will replace it.', delivery: 'We are sorry about the delivery and will send it again today.',
  price: 'We understand and will refund the difference.', support: 'You should have heard from us. Somebody will call you today.',
  fit: 'We will swap it for another size and pay for the parcel.', setup: 'We will call you and set it up together.',
};
/** the oldest review comes first, as they came in */
const byDay = [...LINES].sort((a, b) => (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0));
export const reviews = byDay.map(([product, stars, day, , , , , body], i) => ({ id: i + 1, product: Number(product), stars: Number(stars), posted: `2026-${day}`, body }));
/** what a careful reader says about each review */
export const labels: ReadonlyMap<string, Label> = new Map(LINES.map(([, , , angry, topic, urgency, summary, body]) =>
  [body, { angry: angry === 'y', topic, urgency: Number(urgency), summary, reply: angry === 'y' || Number(urgency) > 0 ? REPLIES[topic] : 'Thank you for telling us!' }]));

/** What the functions are asked, how long an answer takes in milliseconds, and what a call costs compared with others. */
export const FUNCTIONS: Record<keyof Label, { readonly question: string; readonly returns: 'boolean' | 'text' | 'integer'; readonly takes: number; readonly cost: number; readonly holds: number }> = {
  angry: { question: 'Is the writer of this review angry?', returns: 'boolean', takes: 600, cost: 1, holds: 0.3 },
  topic: { question: 'What is it about: quality, delivery, price, support, fit or setup?', returns: 'text', takes: 650, cost: 1, holds: 0.3 },
  urgency: { question: 'How soon does somebody have to react, from 0 (never) to 3 (now)?', returns: 'integer', takes: 700, cost: 1, holds: 0.3 },
  summary: { question: 'What does it say, in at most six words?', returns: 'text', takes: 1000, cost: 3, holds: 0.5 },
  reply: { question: 'What would a friendly shop answer, in one sentence?', returns: 'text', takes: 1400, cost: 5, holds: 0.5 },
};
const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((done, stop) => {
  const t = setTimeout(done, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); stop(signal.reason); });
});
/** The same text takes the same time each time: 70 to 160 percent of the usual. */
export const taking = (fn: keyof Label, text: string): number => FUNCTIONS[fn].takes * (0.7 + ([...text].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0) | 0, fn.length) >>> 8) % 1000 / 1111);
export const read = (fn: keyof Label, text: string): Value => labels.get(text)?.[fn] ?? (FUNCTIONS[fn].returns === 'text' ? `${text.slice(0, 40)}…` : FUNCTIONS[fn].returns === 'boolean' ? false : 0);

/** The shop as a database. `speed` shortens the pauses, `atOnce` is how many calls of a function may be out. */
export function shop({ speed = 1, atOnce = 8 } = {}): Database {
  const db = ask.database()
    .table('reviews', { id: 'integer', product: 'integer', stars: 'integer', posted: 'text', body: 'text' }, reviews)
    .table('products', { id: 'integer', name: 'text', category: 'text', price: 'integer' }, products);
  for (const [name, { returns, cost, holds }] of Object.entries(FUNCTIONS) as [keyof Label, (typeof FUNCTIONS)[keyof Label]][]) {
    db.function(name, { args: ['text'], returns, cost, holds, atOnce, call: async (text: string, { signal }: Call) => { await pause(taking(name, text) / speed, signal); return read(name, text); } } as FunctionOptions);
  }
  return db;
}
