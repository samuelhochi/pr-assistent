import{c as u,i as d,j as m,o as b}from"./chunk-XJGRPJOY.js";var z="#045cb4";function h(e){return e.replace(/\*\*(.+?)\*\*/gs,"$1").replace(/\[\[(.+?)\]\]/gs,"$1")}function S(e){let n=h(e.body).trim();return e.channel==="email"||e.channel==="leserbrief"?[...[e.salutation,n,e.closing,e.sender].map(i=>(i??"").trim()).filter(Boolean).join(`

`)].length:[...n].length}function $(e){let n=[],t=/\*\*(.+?)\*\*|\[\[(.+?)\]\]/gs,i=0,s;for(;s=t.exec(e);)s.index>i&&n.push({text:e.slice(i,s.index),bold:!1,blue:!1}),s[1]!==void 0?n.push({text:s[1],bold:!0,blue:!1}):n.push({text:s[2],bold:!0,blue:!0}),i=t.lastIndex;return i<e.length&&n.push({text:e.slice(i),bold:!1,blue:!1}),n}function O(e,n={colors:!0}){return e.split(/\n{2,}/).map(t=>`<p>${$(t).map(s=>{let o=b(s.text).replace(/\n/g,"<br>");return s.blue&&n.colors?`<strong style="color:${z}">${o}</strong>`:s.bold?`<strong>${o}</strong>`:o}).join("")}</p>`).join(`
`)}function v(e){return e.channel==="email"||e.channel==="leserbrief"?[e.salutation,e.body,e.closing,e.sender].map(n=>(n??"").trim()).filter(Boolean).join(`

`):e.body.trim()}var y=120276,T=120302,j=120812,G={\u00E4:"\u{1D5EE}\u0308",\u00F6:"\u{1D5FC}\u0308",\u00FC:"\u{1D602}\u0308",\u00C4:"\u{1D5D4}\u0308",\u00D6:"\u{1D5E2}\u0308",\u00DC:"\u{1D5E8}\u0308"};function R(e){return[...e].map(n=>{let t=n.charCodeAt(0);return t>=65&&t<=90?String.fromCodePoint(y+t-65):t>=97&&t<=122?String.fromCodePoint(T+t-97):t>=48&&t<=57?String.fromCodePoint(j+t-48):G[n]??n}).join("")}function H(e){return $(e).map(n=>n.bold?R(n.text):n.text).join("")}var D=new Set("der die das und oder aber den dem des ein eine einer eines einem einen ist sind war waren wird werden wurde nicht mit von zu zum zur auf f\xFCr bei aus als auch an in im ins so wie wir ihr sie es er man noch nur schon sich dass da hat haben habe kann k\xF6nnen muss m\xFCssen soll sollen mehr sehr \xFCber unter durch nach vor gegen ohne um bis was wer wenn dann diese dieser dieses jede jeder alle mal doch ja nein dies dort hier heute".split(" "));function x(e){return(e.toLowerCase().match(/[a-zäöüéèàç]{3,}/g)??[]).filter(n=>!D.has(n))}function M(e){return h(e).replace(/^#{1,4}\s.*$/gm," ").replace(/^\s*[-•]\s+/gm,"").replace(/^\s*\d+\.\s+[^:\n]{2,60}:\s*/gm,"").replace(/\s+/g," ").split(new RegExp('(?<=[.!?\xBB])\\s+(?=[A-Z\xC4\xD6\xDC\xAB\u201E"])')).map(n=>n.trim()).filter(n=>n.length>=40&&n.length<=320&&!/https?:\/\/|www\./i.test(n)&&!/^(Quelle|Abruf|Redaktioneller Entwurf)\b/i.test(n))}function K(e){let n=new Set(x([e.media?.title??"",e.media?.snippet??"",...e.topics].join(" "))),t=e.articles.flatMap((r,l)=>M(r.body).map((c,f)=>{let p=x(c),L=p.filter(I=>n.has(I)).length;return{s:c,ai:l,si:f,score:L*3+Math.min(p.length,25)/25-f*.02}}));if(!t.length)return"";let i=P(e),s=e.channel==="email"||e.channel==="leserbrief"?[e.salutation,e.closing,e.sender].join(`

`).length+4:0,o=e.limit-s-(i?i.length+2:0)-10,k=[...t].sort((r,l)=>l.score-r.score),a=[];for(let r of k)if(!(r.s.length+1>o)&&(a.push(r),o-=r.s.length+1,o<40))break;if(!a.length){let r=[...t].sort((l,c)=>l.s.length-c.s.length)[0];a.push({...r,s:r.s.slice(0,Math.max(0,o)).replace(/\s+\S*$/,"")+" \u2026"})}let w=a[0],A=new Set(a.slice(1,3)),g=[...a].sort((r,l)=>r.ai-l.ai||r.si-l.si).map(r=>r===w?`[[${r.s}]]`:A.has(r)?`**${r.s}**`:r.s).join(" "),E=i?`${i}

${g}`:g;return m(d(E))}function P(e){let n=e.media;switch(e.channel){case"leserbrief":return n?`Zum Artikel \xAB${n.title}\xBB${n.source?` (${n.source}${n.publishedAt?`, ${u(n.publishedAt)}`:""})`:""}:`:"";case"kommentar":return"";case"email":return"ich m\xF6chte Ihnen einige zentrale Anliegen der Grundrechtsinitiative weitergeben.";case"linkedin":return""}}var B={email:"eine pers\xF6nliche E-Mail an Kontakte",linkedin:"einen kurzen LinkedIn-Beitrag",leserbrief:"einen Leserbrief an die Redaktion zum unten genannten Medienartikel",kommentar:"einen kurzen Online-Kommentar zum unten genannten Medienartikel"};function U(e){let n=e.channel==="email"||e.channel==="leserbrief"?`Anrede (\xAB${e.salutation}\xBB), Gruss (\xAB${e.closing}\xBB) und Absender (\xAB${e.sender}\xBB) werden automatisch erg\xE4nzt und z\xE4hlen zum Limit. Schreibe nur den Haupttext, h\xF6chstens ${Math.max(100,e.limit-[e.salutation,e.closing,e.sender].join(`

`).length-4)} Zeichen.`:`H\xF6chstens ${e.limit} Zeichen inklusive Leerzeichen.`,t=e.media?`

MEDIENARTIKEL
Titel: ${e.media.title}
Quelle: ${e.media.source}${e.media.publishedAt?`, ${u(e.media.publishedAt)}`:""}
Adresse: ${e.media.url}${e.media.snippet?`
Auszug: ${e.media.snippet}`:""}`:"",i=e.articles.map((s,o)=>`--- GRUNDPOSITIONEN ${o+1}: ${s.title} ---
${s.body.trim()}`).join(`

`);return`Schreibe ${B[e.channel]} f\xFCr die Grundrechtsinitiative auf der Grundlage unserer Grundpositionen unten.

REGELN
- Schweizer Hochdeutsch: \xABss\xBB statt \xAB\xDF\xBB, Anf\xFChrungszeichen als \xABGuillemets\xBB.
- ${n}
- Verwende nur Aussagen, die in den Grundpositionen stehen. Erfinde keine Zahlen, Zitate oder Quellen. Trenne die vorgeschlagene von der geltenden Rechtslage.
- Markiere 2 bis 3 Kerns\xE4tze mit **doppelten Sternen** und genau einen Schl\xFCsselsatz mit [[doppelten eckigen Klammern]].
- Gib nur den Text aus, in einem Codeblock, ohne Erkl\xE4rungen.
- Themen: ${e.topics.join(", ")}.${t}

${i}`}function Z(e,n){return`Erstelle ein Bild f\xFCr folgenden LinkedIn-Beitrag.

DESIGNREGELN
${e.trim()}

BEITRAG
${h(n).slice(0,1200)}`}function _(e){let n=e.trim(),t=n.match(/```(?:[a-z]*)\n?([\s\S]*?)```/i);return t&&(n=t[1].trim()),m(d(n))}function Q(e,n){let t=e.body;for(;S({...e,body:t})>n&&t.length>0;){let i=t.replace(/\s*[^.!?]*[.!?]?\s*$/,"");t=i.length<t.length?i:t.slice(0,-1)}return(t.match(/\*\*/g)?.length??0)%2&&(t=t.replace(/\*\*(?!.*\*\*)/s,"")),(t.match(/\[\[/g)?.length??0)>(t.match(/\]\]/g)?.length??0)&&(t=t.replace(/\[\[(?!.*\[\[)/s,"")),t.trim()}export{h as a,S as b,$ as c,O as d,v as e,H as f,M as g,K as h,U as i,Z as j,_ as k,Q as l};
