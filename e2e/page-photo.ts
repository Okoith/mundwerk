import sharp from 'sharp';

/** A page of an invented cookbook, drawn here. The colour tells the fake Claude what to answer. */
export function drawPage(color = '#f3e6cc', { title = 'Mondfladen', size = 1500 } = {}): Promise<Buffer> {
  const lines = ['Für 4 Personen', '', '250 g Mondmehl', '½ TL Sternensalz', '2 cups Buttermilch', '1 Tasse (240 ml) Wasser', '2▒▒ g Nebelzucker', 'etwas Öl', '', 'Den Teig verkneten und', '1 Stunde ruhen lassen.', 'Bei 180 °C 20-25 Min. backen.'];
  const text = lines.map((line, index) => `<text x="70" y="${230 + index * 62}" font-size="42" font-family="serif" fill="#3b2f25">${line}</text>`).join('');
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="750" height="1000"><rect width="750" height="1000" fill="${color}"/>
       <text x="70" y="130" font-size="72" font-family="serif" fill="#a03a12">${title}</text>${text}</svg>`,
    ),
  )
    .resize(Math.round(size * 0.75))
    .jpeg({ quality: 88 })
    .toBuffer();
}
