const paypal = require("paypal-rest-sdk");
require("dotenv").config();

paypal.configure({
    mode: "sandbox", // altere para "live" em produção
    client_id: process.env.PAYPAL_CLIENT_ID,
    client_secret: process.env.PAYPAL_SECRET
});

module.exports = {
    createOrder(ebook) {
        return new Promise((resolve, reject) => {
            const paymentJson = {
                intent: "sale",
                payer: { payment_method: "paypal" },
                transactions: [{
                    amount: {
                        currency: "USD",
                        total: ebook.preco.toFixed(2)
                    },
                    custom: String(ebook.id) // associar ID do ebook
                }],
                redirect_urls: {
                    return_url: "https://seusite.com/obrigado.html",
                    cancel_url: "https://seusite.com/checkout.html?cancelado=1"
                }
            };

            paypal.payment.create(paymentJson, (err, payment) => {
                if (err) reject(err);
                else resolve(payment);
            });
        });
    }
};