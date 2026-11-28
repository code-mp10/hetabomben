# 💣 HETA BOMBEN

**Säg ett ord. Kasta bomben. Överlev.**
Ett partyspel som körs helt i mobilerna – ingen TV, ingen dator, ingen app. Bara en länk.

## Regeln (hela regelboken)

> Säg ett ord i kategorin **högt** – tryck på en kompis för att kasta bomben. Smäller den hos dig förlorar du ett liv. Sist kvar vinner.

- Alla har ❤️❤️❤️.
- Stubinen är hemlig (14–32 sekunder). Bomben tickar och skakar snabbare och snabbare.
- Du måste hålla bomben minst en sekund innan du kan kasta (= säg ordet!).
- Du kan inte kasta tillbaka direkt till den som just gav dig bomben.
- Gänget är domare: säger någon något dumt – bua högt.

## Se hur det ser ut

Öppna [`demo.html`](demo.html) – fyra mobiler sida vid sida där tre botar spelar mot dig.

## Så startar ni

1. En person öppnar spelet och trycker **SKAPA SPEL**.
2. De andra scannar QR-koden på hans skärm (eller trycker *Gå med* och skriver koden).
3. Värden trycker **TÄND STUBINEN 🔥**.

Funkar för 2–12 spelare. En match tar ca 5–10 minuter.

> Värdens mobil håller i spelet – den ska vara igång hela matchen (spelet försöker hålla skärmen tänd automatiskt).

## Lägg upp gratis på GitHub Pages

1. Skapa ett nytt repo på GitHub, t.ex. `hetabomben`, och ladda upp alla filer i den här mappen.
2. Gå till **Settings → Pages**, välj *Deploy from a branch*, branch `main` och mapp `/ (root)`. Spara.
3. Efter någon minut ligger spelet på `https://<ditt-användarnamn>.github.io/hetabomben/`.
4. Skicka länken i gruppchatten – klart.

## Hur det funkar tekniskt

Ingen server behövs. Mobilerna pratar direkt med varandra via WebRTC ([PeerJS](https://peerjs.com)). PeerJS gratis molntjänst används bara för att mobilerna ska hitta varandra; själva spelet går direkt mellan telefonerna.

- Bäst på samma wifi. Funkar oftast även på 4G/5G, men vissa mobilnät blockerar direktanslutningar – byt då till samma wifi.
- Tappar någon anslutningen (låst skärm) försöker spelet återansluta automatiskt.
- iPhone stöder inte vibration i webbläsaren – där blir det blixt och ljud i stället.

## Gör det till ert eget

Alla kategorier ligger i [`js/categories.js`](js/categories.js). De handlar bara om allmänna saker (ölmärken, bilar, filmer…) – inga frågor om personerna som spelar, så alla kan vara med på lika villkor även om man inte känner varandra. Lägg gärna till egna i samma stil.
Liv, stubintid och minsta hålltid ändras överst i [`js/app.js`](js/app.js).

```
index.html          – sidan
css/style.css       – utseendet
js/app.js           – spellogik + nätverk
js/categories.js    – kategorierna
vendor/             – PeerJS och QR-kodsgenerator (MIT)
```
