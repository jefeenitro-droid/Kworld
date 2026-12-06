# Kworld — servidor multiplayer

Arquivos: `server.js` e `package.json` (sem dependências).

## Testar no seu computador
    node server.js          # porta 3000
No jogo: Online → Endereço do servidor: `localhost:3000` (ou o IP do PC na rede, ex. `192.168.0.10:3000`).

## Publicar de graça no Render
1. Crie um repositório no GitHub com `server.js` e `package.json` (pode incluir o jogo como `index.html`).
2. render.com → New → Web Service → escolha o repositório.
3. Runtime: Node · Build command: (vazio) · Start command: `node server.js` · Plano: Free.
4. Quando ficar online, copie o endereço (ex. `kworld-abc.onrender.com`).
5. No jogo: Online → Endereço do servidor → cole o endereço → Criar sala → passe o código de 4 letras aos amigos.

O plano grátis dorme após ~15 min sem uso e a primeira conexão leva ~1 min.
Para evitar, crie um monitor gratuito (UptimeRobot) que acesse `https://SEU-ENDERECO/health` a cada 5 min.
