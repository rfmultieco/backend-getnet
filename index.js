import express from 'express';
import bodyParser from 'body-parser';
import dotenv from 'dotenv';
import axios from 'axios';

dotenv.config();
const app = express();
app.use(bodyParser.json());

const PORT = process.env.PORT || 3000;
const GETNET_BASE_URL = process.env.GETNET_BASE_URL;
const BITRIX_WEBHOOK_URL = process.env.BITRIX_WEBHOOK_URL;
const SELLER_ID = process.env.SELLER_ID;

// --- Função para pegar token Getnet ---
async function getToken() {
    const clientId = process.env.GETNET_CLIENT_ID;
    const clientSecret = process.env.GETNET_CLIENT_SECRET;
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    const { data } = await axios.post(
        `${GETNET_BASE_URL}/auth/oauth/v2/token`,
        'scope=oob&grant_type=client_credentials',
        {
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Authorization': `Basic ${auth}`
            }
        }
    );

    return data.access_token;
}

// --- Endpoint checkout ---
app.post('/checkout', async (req, res) => {
    const { deal_id, valor, email, tipo } = req.body;
    try {
        const token = await getToken();
        const payload = {
            seller_id: SELLER_ID,
            amount: Math.round(valor * 100),
            currency: 'BRL',
            order: { order_id: deal_id, sales_tax: 0 },
            customer: { name: 'Cliente', email },
            type: tipo || 'CARD',
            soft_descriptor: 'RF MultiEco'
        };

        const response = await axios.post(
            `${GETNET_BASE_URL}/v1/payments`,
            payload,
            { headers: { Authorization: `Bearer ${token}` } }
        );

        res.json({ checkout_url: response.data.payment_link, payment_id: response.data.payment_id });
    } catch (err) {
        console.error(err.response?.data || err);
        res.status(500).send('Erro ao criar transação');
    }
});

// --- Endpoint webhook Getnet ---
app.post('/webhook/pagamento', async (req, res) => {
    const { status, payment_id, amount, order_id } = req.body;
    try {
        if (status === 'APPROVED' || status === 'PAID') {
            await axios.post(BITRIX_WEBHOOK_URL, {
                id: order_id,
                fields: { STAGE_ID: 'WON' }
            });

            const comment_url = BITRIX_WEBHOOK_URL.replace('batch.json','crm.timeline.comment.add.json');
            await axios.post(comment_url, {
                fields: {
                    ENTITY_ID: order_id,
                    ENTITY_TYPE: 'DEAL',
                    COMMENT: `Getnet: ${status}, valor: ${amount/100}, pagamento ID: ${payment_id}`
                }
            });
        }
        res.status(200).send('ok');
    } catch (e) {
        console.error(e.response?.data || e);
        res.status(500).send('Erro ao atualizar Bitrix');
    }
});

// --- Teste rápido ---
app.get('/', (req, res) => res.send('Backend Getnet ativo!'));

app.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));
