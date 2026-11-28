import http from 'k6/http';
import { check, sleep } from 'k6';
import { randomString } from 'https://jslib.k6.io/k6-utils/1.2.0/index.js';

export const options = {
    stages: [
        { duration: '10s', target: 50 },  // 10 second me ramp-up karke 50 concurrent users (VUs) par le jao
        { duration: '20s', target: 50 },  // 20 second tak lagatar 50 VUs ka load rakho
        { duration: '10s', target: 100 }, // Push karke 100 VUs karo (stress check)
        { duration: '10s', target: 0 },   // Ramp down
    ],
    thresholds: {
        http_req_duration: ['p(95)<200','p(99)<500'], // Register light ho gaya hai, toh p95 200ms ke andar aana chahiye
        http_req_failed: ['rate<0.01'],   // Error rate 1% se kam hona chahiye
    },
};

const GATEWAY_URL = 'http://localhost:4040';
// Apni K6 script me HEADERS ko thoda change kar
const HEADERS = { 
    'Content-Type': 'application/json',
    'Connection': 'keep-alive' // 👈 Ye line TCP ports khatam hone se bachayegi
};

export default function () {
    // Har request ke liye unique email generate karna taaki duplicate key error na aaye
    const uniqueId = randomString(8);
    const payload = JSON.stringify({
        name: `Test User ${uniqueId}`,
        email: `reg_test_${uniqueId}@example.com`,
        password: 'Password@123'
    });

    const res = http.post(`${GATEWAY_URL}/auth/register`, payload, { headers: HEADERS });

    check(res, {
        'Register status is 200 or 201': (r) => r.status === 200 || r.status === 201,
        'Token received successfully': (r) => {
            try {
                return r.json('token') !== undefined;
            } catch (e) {
                return false;
            }
        }
    });

    // Real-world user behavior jaisa chota sleep
    sleep(0.2);
}