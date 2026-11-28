import http from 'k6/http';
import { check, sleep } from 'k6';
import { randomString } from 'https://jslib.k6.io/k6-utils/1.2.0/index.js';
import { INTERNAL_IP } from './co.js';

// Test Configuration for Student Flow with Per-Route Latency Breakdown
export const options = {
    stages: [
        { duration: '10s', target: 60 },
        { duration: '30s', target: 60 },
        { duration: '10s', target: 60 },
    ],
    thresholds: {
        http_req_duration: ['p(95)<600', 'p(99)<1200'],
        http_req_failed: ['rate<0.01'],
        // Har route ka alag breakdown dekhne ke liye tags:
        'http_req_duration{route:POST_register}': ['p(95)<1000'],
        'http_req_duration{route:POST_resend_otp}': ['p(95)<1000'],
        'http_req_duration{route:POST_verify_otp}': ['p(95)<1000'],
        'http_req_duration{route:POST_register_final}': ['p(95)<1000'],
        'http_req_duration{route:POST_login}': ['p(95)<1000'],
        'http_req_duration{route:GET_learnings}': ['p(95)<1000'],
        'http_req_duration{route:GET_cart}': ['p(95)<1000'],
        'http_req_duration{route:GET_all_courses}': ['p(95)<1000'],
        'http_req_duration{route:GET_course_detail}': ['p(95)<1000'],
        'http_req_duration{route:POST_add_cart}': ['p(95)<1000'],
        'http_req_duration{route:POST_create_order}': ['p(95)<1000'],
        'http_req_duration{route:POST_payment_verify}': ['p(95)<1000'],
    },
};

const GATEWAY_URL = `http://${INTERNAL_IP}:30000`;
const HEADERS = { 
    'Content-Type': 'application/json',
    'Connection': 'keep-alive'
};

export default function () {
    const jar = http.cookieJar();
    jar.clear(GATEWAY_URL);

    const randomSuffix = `${__VU}_${__ITER}_${randomString(6)}_${Math.floor(100000+Math.random()*900000)}`;
    const payload = JSON.stringify({
        name: `Student_${randomSuffix}`,
        email: `student_${randomSuffix}@example.com`,
        password: 'Password@123'
    });
    const testOtp = 100000;

    // =========================================================================
    // STEP 1: AUTH FLOW (Register -> Resend OTP -> Verify -> Final -> Login)
    // =========================================================================
    const regRes = http.post(`${GATEWAY_URL}/auth/register`, payload, {
        headers: HEADERS,
        tags: { route: 'POST_register' }
    });
    let activeToken = '';
    if (regRes.status === 200 || regRes.status === 201) {
        try {
            activeToken = regRes.json('token');
        } catch (e) {
            return;
        }
    } else {
        return;
    }

    sleep(0.2);

    // Resend OTP
    http.post(`${GATEWAY_URL}/auth/resend-otp`, JSON.stringify({ token: activeToken }), {
        headers: HEADERS,
        tags: { route: 'POST_resend_otp' }
    });
    sleep(0.2);

    // Verify OTP
    const verifyPayload = JSON.stringify({ token: activeToken, otp: testOtp });
    http.post(`${GATEWAY_URL}/auth/verify-otp`, verifyPayload, {
        headers: HEADERS,
        tags: { route: 'POST_verify_otp' }
    });
    sleep(0.2);

    // Register Final
    http.post(`${GATEWAY_URL}/auth/register-final`, JSON.stringify({ token: activeToken }), {
        headers: HEADERS,
        tags: { route: 'POST_register_final' }
    });
    sleep(0.2);

    // Login
    const loginPayload = JSON.stringify({ email: `student_${randomSuffix}@example.com`, password: 'Password@123' });
    const loginRes = http.post(`${GATEWAY_URL}/auth/login`, loginPayload, {
        headers: HEADERS,
        tags: { route: 'POST_login' }
    });
    
    const loginOk = check(loginRes, {
        'Student Login status is 200': (r) => r.status === 200,
        'Login success true': (r) => {
            try { return r.json('success') === true; } catch (e) { return false; }
        }
    });

    if (!loginOk) return;

    // =========================================================================
    // STEP 2: INITIAL PROFILE & CART WARMUP
    // =========================================================================
    sleep(0.2);
    http.get(`${GATEWAY_URL}/user/learnings`, {
        headers: HEADERS,
        tags: { route: 'GET_learnings' }
    });
    
    sleep(0.2);
    http.get(`${GATEWAY_URL}/user/cart`, {
        headers: HEADERS,
        tags: { route: 'GET_cart' }
    });

    // =========================================================================
    // STEP 3: BROWSE COURSES & SELECT 1 TO 3 RANDOM COURSES
    // =========================================================================
    sleep(0.3);
    const getAllCoursesRes = http.get(`${GATEWAY_URL}/course`, {
        headers: HEADERS,
        tags: { route: 'GET_all_courses' }
    });
    
    let availableCourses = [];
    if (getAllCoursesRes.status === 200) {
        try {
            availableCourses = getAllCoursesRes.json('data') || [];
        } catch (e) {
            availableCourses = [];
        }
    }

    if (availableCourses.length > 0) {
        const numberOfCoursesToBuy = Math.floor(Math.random() * Math.min(availableCourses.length, 3)) + 1;
        let selectedCourseIds = [];

        for (let i = 0; i < numberOfCoursesToBuy; i++) {
            let randomIndex = Math.floor(Math.random() * availableCourses.length);
            let chosenId = availableCourses[randomIndex]._id;
            if (chosenId && !selectedCourseIds.includes(chosenId)) {
                selectedCourseIds.push(chosenId);
            }
        }

        if (selectedCourseIds.length > 0) {
            // View Single Course Detail (Triggers gRPC GetUserCourse)
            sleep(0.2);
            http.get(`${GATEWAY_URL}/course/${selectedCourseIds[0]}`, {
                headers: HEADERS,
                tags: { route: 'GET_course_detail' }
            });

            // =========================================================================
            // STEP 4: ADD TO CART
            // =========================================================================
            for (let courseId of selectedCourseIds) {
                sleep(0.2);
                http.post(`${GATEWAY_URL}/user/cart`, JSON.stringify({ courseId }), {
                    headers: HEADERS,
                    tags: { route: 'POST_add_cart' }
                });
            }

            // Verify Updated Cart
            sleep(0.2);
            http.get(`${GATEWAY_URL}/user/cart`, {
                headers: HEADERS,
                tags: { route: 'GET_cart' }
            });

            // =========================================================================
            // STEP 5: PAYMENT & OUTBOX TRANSACTION FLOW
            // =========================================================================
            sleep(0.3);
            const orderPayload = JSON.stringify({
                course: selectedCourseIds.map(id => ({ _id: id }))
            });

            const createOrderRes = http.post(`${GATEWAY_URL}/payment/create-order`, orderPayload, {
                headers: HEADERS,
                tags: { route: 'POST_create_order' }
            });
            
            const orderCreatedOk = check(createOrderRes, {
                'Create Order status 200': (r) => r.status === 200,
            });

            if (orderCreatedOk) {
                let orderData = null;
                try {
                    orderData = createOrderRes.json('data');
                } catch (e) {
                    orderData = null;
                }

                if (orderData && orderData.notes && orderData.notes.idempKey) {
                    sleep(0.3);
                    const verifyPayload = JSON.stringify({
                        razorpay_order_id: orderData.id || "order_mock_123",
                        razorpay_payment_id: `pay_${randomString(10)}`,
                        razorpay_signature: `mock_signature_${randomString(10)}`,
                        notes: { idempKey: orderData.notes.idempKey }
                    });

                    const verifyPayRes = http.post(`${GATEWAY_URL}/payment/verify`, verifyPayload, {
                        headers: HEADERS,
                        tags: { route: 'POST_payment_verify' }
                    });
                    
                    check(verifyPayRes, {
                        'Verify Payment status 200': (r) => r.status === 200,
                        'Transaction & Outbox success': (r) => {
                            try { return r.json('success') === true; } catch (e) { return false; }
                        }
                    });
                }
            }
        }
    }

    sleep(1);
}