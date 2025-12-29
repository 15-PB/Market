const express = require("express");
const fs = require("fs");
const crypto = require("crypto");
const cors = require("cors");
require("dotenv").config();

const paypal = require("./paypal");

const app = express();
app.use(express.json());
app.use(cors());

// Carregar dados
let ebooks = JSON.parse(fs.readFileSync("ebooks.json"));
let tempLinks = JSON.parse(fs.readFileSync("temp-links.json"));
let sales = JSON.parse(fs.readFileSync("sales.json"));

function saveEbooks() {
    fs.writeFileSync("ebooks.json", JSON.stringify(ebooks, null, 2));
}

function saveLinks() {
    fs.writeFileSync("temp-links.json", JSON.stringify(tempLinks, null, 2));
}

function saveSales() {
    fs.writeFileSync("sales.json", JSON.stringify(sales, null, 2));
}

// Middleware simples de "autenticação" por token (para admin)
function adminAuth(req, res, next) {
    const token = req.headers["x-admin-token"];
    if (!token || token !== process.env.ADMIN_TOKEN) {
        return res.status(401).json({ error: "Não autorizado" });
    }
    next();
}

// Login admin: gera token em memória (poderia ser JWT, mas mantendo simples)
let currentAdminToken = null;

app.post("/admin/login", (req, res) => {
    const { user, pass } = req.body;
    if (user === process.env.ADMIN_USER && pass === process.env.ADMIN_PASS) {
        currentAdminToken = crypto.randomBytes(24).toString("hex");
        process.env.ADMIN_TOKEN = currentAdminToken;
        return res.json({ token: currentAdminToken });
    }
    res.status(401).json({ error: "Credenciais inválidas" });
});

// CRUD de eBooks (admin)

// listar
app.get("/admin/ebooks", adminAuth, (req, res) => {
    res.json(ebooks);
});

// criar
app.post("/admin/ebooks", adminAuth, (req, res) => {
    const { titulo, descricao, descricaoLonga, preco, capa, arquivo } = req.body;
    const id = ebooks.length ? Math.max(...ebooks.map(e => e.id)) + 1 : 1;
    const novo = { id, titulo, descricao, descricaoLonga, preco: Number(preco), capa, arquivo };
    ebooks.push(novo);
    saveEbooks();
    res.status(201).json(novo);
});

// editar
app.put("/admin/ebooks/:id", adminAuth, (req, res) => {
    const id = Number(req.params.id);
    const idx = ebooks.findIndex(e => e.id === id);
    if (idx === -1) return res.status(404).json({ error: "eBook não encontrado" });

    const { titulo, descricao, descricaoLonga, preco, capa, arquivo } = req.body;
    ebooks[idx] = {
        ...ebooks[idx],
        titulo,
        descricao,
        descricaoLonga,
        preco: Number(preco),
        capa,
        arquivo
    };
    saveEbooks();
    res.json(ebooks[idx]);
});

// deletar
app.delete("/admin/ebooks/:id", adminAuth, (req, res) => {
    const id = Number(req.params.id);
    ebooks = ebooks.filter(e => e.id !== id);
    saveEbooks();
    res.status(204).end();
});

// Listagem pública de eBooks (para o frontend loja)
app.get("/ebooks", (req, res) => {
    res.json(ebooks);
});

// Criar pedido PayPal
app.post("/create-order", async (req, res) => {
    try {
        const ebook = ebooks.find(e => e.id == req.body.ebookId);
        if (!ebook) return res.status(404).json({ error: "eBook não encontrado" });

        const order = await paypal.createOrder(ebook);
        res.json({ orderID: order.id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Erro ao criar pedido" });
    }
});

// Webhook PayPal
app.post("/webhook", (req, res) => {
    const event = req.body;

    // Aqui você deve validar a assinatura do webhook com o SDK,
    // mas estou mantendo o exemplo conceitual.
    if (event.event_type === "CHECKOUT.ORDER.APPROVED") {
        const order = event.resource;
        const orderId = order.id;
        const amount = order.purchase_units[0].amount.value;
        const customId = order.purchase_units[0].custom_id; // id do ebook
        const buyerEmail = order.payer.email_address;

        const ebookId = Number(customId);

        // grava venda
        const venda = {
            orderId,
            ebookId,
            buyerEmail,
            amount: Number(amount),
            date: new Date().toISOString()
        };
        sales.push(venda);
        saveSales();

        // gera link temporário
        const token = crypto.randomBytes(20).toString("hex");
        const hours = Number(process.env.LINK_EXPIRATION_HOURS || 24);
        const expires = Date.now() + hours * 60 * 60 * 1000;

        tempLinks[token] = { ebookId, expires };
        saveLinks();

        console.log("Venda registrada e link gerado:", token);

        // aqui você poderia enviar e-mail com esse token
        // ex: https://seusite.com/download/TOKEN
    }

    res.sendStatus(200);
});

// Download com link temporário
app.get("/download/:token", (req, res) => {
    const token = req.params.token;
    const link = tempLinks[token];

    if (!link || Date.now() > link.expires) {
        return res.status(403).send("Link inválido ou expirado.");
    }

    const ebook = ebooks.find(e => e.id == link.ebookId);
    if (!ebook) return res.status(404).send("Arquivo não encontrado.");

    // redireciona para Google Drive/Dropbox/S3
    res.redirect(ebook.arquivo);
});

// Estatísticas para o dashboard admin
app.get("/admin/stats", adminAuth, (req, res) => {
    const totalVendas = sales.length;
    const totalFaturado = sales.reduce((sum, s) => sum + s.amount, 0);

    // agrupar por ebook
    const vendasPorEbook = {};
    sales.forEach(s => {
        if (!vendasPorEbook[s.ebookId]) vendasPorEbook[s.ebookId] = 0;
        vendasPorEbook[s.ebookId] += 1;
    });

    const ranking = Object.entries(vendasPorEbook)
        .map(([ebookId, count]) => {
            const ebook = ebooks.find(e => e.id == ebookId);
            return {
                ebookId: Number(ebookId),
                titulo: ebook ? ebook.titulo : "Desconhecido",
                vendas: count
            };
        })
        .sort((a, b) => b.vendas - a.vendas);

    res.json({
        totalVendas,
        totalFaturado,
        ranking
    });
});

// Servidor
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Servidor rodando na porta " + PORT)); 