# DamasBet 2D & 3D

MVP completo em UTF-8 pt-BR para jogo de damas com apostas, área do jogador, área administrativa, carteiras, afiliados, loja de cosméticos e tabuleiro com visual 2D/3D.

## Funcionalidades

- Landing page principal sobre a plataforma
- Login e cadastro com bônus inicial de demonstração
- Carteira com depósito manual MVP e solicitação de saque
- Matchmaking por salas configuráveis pelo admin
- Sala personalizada com código de convite
- Regras de damas com captura obrigatória
- Cronômetro de 40 segundos por jogada
- Derrota por tempo esgotado ou queda de conexão
- Loja para avatar, design das peças e coroa
- Link de afiliado e comissão configurável pelo admin
- Dashboard administrativo com métricas, usuários, saques e gestão das salas
- Backend com armazenamento em memória
- Estrutura pronta para deploy no Render

## Acesso demo

- Admin: `admin@damasbet.com` / `123456`
- Jogador: `demo@damasbet.com` / `123456`

## Rodando localmente

```bash
npm install
npm start
```

Abra `http://localhost:3000`.

## Observações

- O banco é totalmente em memória, então os dados reiniciam a cada restart.
- O depósito é simulado para MVP.
