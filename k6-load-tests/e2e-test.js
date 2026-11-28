import http from 'k6/http';
import { check, sleep } from 'k6';
import { randomString } from 'https://jslib.k6.io/k6-utils/1.2.0/index.js';
import { INTERNAL_IP } from './co.js';

// Test Configuration (Strictly 7 Instructors, 1 Iteration each)
export const options = {
    scenarios: {
        instructor_setup: {
            executor: 'per-vu-iterations',
            vus: 7,           // Exact 7 VUs (Instructors)
            iterations: 1,    // Har instructor sirf 1 hi baar chalega (No looping)
            maxDuration: '30s' // Test chahe jitni der chale, timeout nahi hoga
        }
    },
    thresholds: {
        http_req_duration: ['p(95)<500', 'p(99)<1000'],
        http_req_failed: ['rate<0.01'],
    },
};

const GATEWAY_URL = `http://${INTERNAL_IP}:30000`;
const HEADERS = { 'Content-Type': 'application/json' };

// Base course templates
const instructorCourses = [
    { title: "Course Alpha One", subTitle: "Sub ABCDEF", category: "Dev", price: 999, tag: "v1" },
    { title: "Course Bravo Two", subTitle: "Sub GHIJKL", category: "Dev", price: 1299, tag: "v2" },
    { title: "Course Charlie Three", subTitle: "Sub MNOPQR", category: "Data", price: 1499, tag: "v3" },
    { title: "Course Delta Four", subTitle: "Sub STUVWX", category: "Cloud", price: 1999, tag: "v4" },
    { title: "Course Echo Five", subTitle: "Sub YZABCD", category: "Security", price: 799, tag: "v5" },
    { title: "Course Foxtrot Six", subTitle: "Sub EFGHIJ", category: "DevOps", price: 2499, tag: "v6" },
    { title: "Course Golf Seven", subTitle: "Sub KLMNOP", category: "AI", price: 2999, tag: "v7" }
];

export default function () {
    // Naya user, nayi cookies
    const jar = http.cookieJar();
    jar.clear(GATEWAY_URL);

    // Instructor user payload
    const randomSuffix = `Instructor_VU${__VU}_${randomString(6)}`;
    const payload = {
        name: `User ${randomSuffix}`,
        email: `test_${randomSuffix}@example.com`,
        password: 'Password@123'
    };
    const testOtp = 100000;

    // 1. POST /auth/register
    const regRes = http.post(`${GATEWAY_URL}/auth/register`, JSON.stringify(payload), { headers: HEADERS });
    check(regRes, {
        'Register status is 200/201': (r) => r.status === 200 || r.status === 201,
        'Token received': (r) => r.json('token') !== undefined
    });

    let activeToken = '';
    if (regRes.status === 200 || regRes.status === 201) {
        activeToken = regRes.json('token');
    } else {
        return;
    }

    // 2. POST /auth/resend-otp
    sleep(0.5);
    const resendRes = http.post(`${GATEWAY_URL}/auth/resend-otp`, JSON.stringify({ token: activeToken }), { headers: HEADERS });
    check(resendRes, { 'Resend OTP status is 200': (r) => r.status === 200 });

    // 3. POST /auth/verify-otp
    sleep(0.5);
    const verifyPayload = { token: activeToken, otp: testOtp };
    const verifyRes = http.post(`${GATEWAY_URL}/auth/verify-otp`, JSON.stringify(verifyPayload), { headers: HEADERS });
    check(verifyRes, { 'Verify OTP status is 200': (r) => r.status === 200 });

    // 4. POST /auth/register-final
    sleep(0.5);
    const finalRes = http.post(`${GATEWAY_URL}/auth/register-final`, JSON.stringify({ token: activeToken }), { headers: HEADERS });
    check(finalRes, { 'Register Final status is 200': (r) => r.status === 200 });

    // 5. POST /auth/login
    sleep(0.5);
    const loginPayload = { email: payload.email, password: payload.password };
    const loginRes = http.post(`${GATEWAY_URL}/auth/login`, JSON.stringify(loginPayload), { headers: HEADERS });
    const loginOk = check(loginRes, { 'Login status is 200': (r) => r.status === 200 });

    if (!loginOk) return;

    // 6 & 7. GET learnings & cart (Just to warm up the DB for this user)
    sleep(0.5);
    http.get(`${GATEWAY_URL}/user/learnings`, { headers: HEADERS });
    sleep(0.5);
    http.get(`${GATEWAY_URL}/user/cart`, { headers: HEADERS });

    // =========================================================================
    // 8. INSTRUCTOR COURSE CREATION LOGIC (2 to 5 random courses per instructor)
    // =========================================================================

    // Generate a random number between 2 and 5
    const numCoursesToCreate = Math.floor(Math.random() * 4) + 2;

    for (let i = 0; i < numCoursesToCreate; i++) {
        // Randomly pick a base template from the array
        const randomTemplateIndex = Math.floor(Math.random() * instructorCourses.length);
        const myCourseTemplate = instructorCourses[randomTemplateIndex];

        const coursePayload = {
            course: {
                // Title and tag me random string add kar rahe hain taaki duplicate conflict na aaye
                title: `${myCourseTemplate.title} - Set ${i + 1} (${randomString(4)})`,
                subTitle: myCourseTemplate.subTitle,
                instructor: `Instructor VU_${__VU}`,
                category: myCourseTemplate.category,
                price: myCourseTemplate.price + Math.floor(Math.random() * 500), // Thoda price variation
                is_paid: true,
                tag: `${myCourseTemplate.tag}_${randomString(3)}`,
                languages_avaliable: ["English", "Hindi"],
                number_of_lectures: 2,
                what_you_will_learn: ["Backend architecture", "Database optimization"],
                sections: [
                    {
                        title: "Section A: Basics",
                        lecture: [{ title: "Lecture A1: Introduction" }]
                    },
                    {
                        title: "Section B: Advanced",
                        lecture: [{ title: "Lecture B1: Deep Dive" }]
                    }
                ]
            }
        };

        sleep(1); // Course banate waqt 1 second ka thahraav (realistic flow)
        const createCourseRes = http.post(`${GATEWAY_URL}/course/create`, JSON.stringify(coursePayload), { headers: HEADERS });

        let isOk = check(createCourseRes, {
            'Instructor Course create status 200': (r) => r.status == 200,
            'Course created successfully': (r) => r.json('msg') == 'data serverd'
        });
        if (!isOk) {
            console.log(`❌ COURSE FAILED [Status: ${createCourseRes.status}] | Response: ${createCourseRes.body}`);
        }
    }

    // Yahan aakar VU ruk jayega. Iteration = 1 complete.
    sleep(1);
}