/**
 * MediLink AI Chatbot - Main Application Logic
 * Integrates AWS Lex SDK (Production Mode) & Offline Custom NLU Simulator (Simulation Mode)
 */

// Global Application State
const state = {
    activeTab: 'patient-portal',
    activeAwsView: 'lex',
    awsConfig: {
        region: 'us-east-1',
        cognitoPoolId: '',
        botId: '',
        botAliasId: '',
        isConnected: false
    },
    sessionId: 'session-' + Math.floor(Math.random() * 1000000),
    appointments: [],
    
    // Lex NLU Simulation State
    nlu: {
        activeIntent: null,      // 'BookAppointment', 'SymptomGuidance', 'HospitalRecommendation'
        slotToElicit: null,      // Current slot name we are asking for
        slots: {},               // Filled slots: { PatientName, Department, DoctorName, AppointmentDate, AppointmentTime, Symptom, Location }
        sessionAttributes: {},
        dialogState: 'None'      // 'None', 'InProgress', 'Fulfilled', 'Failed'
    },
    
    // Metrics stats for CloudWatch
    metrics: {
        totalRequests: 0,
        failedRequests: 0,
        automatedBookings: 0,
        manualBookings: 0,
        latencies: []
    }
};

// Medical Data Config (Mirrors Lambda function logic)
const DEPARTMENTS = {
    'cardiology': { name: 'Cardiology', doctors: ['Dr. Alan Vance', 'Dr. Sarah Jenkins'] },
    'pediatrics': { name: 'Pediatrics', doctors: ['Dr. Emily Ross', 'Dr. James Carter'] },
    'orthopedics': { name: 'Orthopedics', doctors: ['Dr. Robert Chen', 'Dr. Lisa Davis'] },
    'general medicine': { name: 'General Medicine', doctors: ['Dr. Michael Patel', 'Dr. Sofia Kowalski'] },
    'dermatology': { name: 'Dermatology', doctors: ['Dr. Karen Taylor', 'Dr. David Kim'] }
};

const SYMPTOM_MAP = {
    'chest': 'cardiology', 'heart': 'cardiology', 'breath': 'cardiology',
    'child': 'pediatrics', 'baby': 'pediatrics',
    'fever': 'general medicine', 'cough': 'general medicine', 'cold': 'general medicine', 'flu': 'general medicine', 'headache': 'general medicine',
    'bone': 'orthopedics', 'joint': 'orthopedics', 'back': 'orthopedics', 'knee': 'orthopedics',
    'skin': 'dermatology', 'rash': 'dermatology', 'acne': 'dermatology', 'hair': 'dermatology'
};

const HOSPITALS = [
    { name: 'City Central Hospital', address: '123 Health Ave, Metro City', rating: '4.8' },
    { name: 'St. Jude General Hospital', address: '567 Wellness Blvd, Metro City', rating: '4.6' },
    { name: 'Mercy Medical Clinic', address: '789 Care Rd, North Suburbs', rating: '4.5' }
];

// IAM Policies defined in JSON
const IAM_POLICIES = {
    lambda: {
        title: "Role: hospital-chatbot-lambda-role",
        pills: ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"],
        json: `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "logs:CreateLogGroup",
        "logs:CreateLogStream",
        "logs:PutLogEvents"
      ],
      "Resource": "arn:aws:logs:*:*:*"
    }
  ]
}`
    },
    lex: {
        title: "Role: hospital-chatbot-lex-role",
        pills: ["lambda:InvokeFunction", "logs:CreateLogStream", "logs:PutLogEvents"],
        json: `{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "lambda:InvokeFunction"
      ],
      "Resource": "arn:aws:lambda:*:*:function:hospital-chatbot-fulfillment"
    },
    {
      "Effect": "Allow",
      "Action": [
        "logs:CreateLogStream",
        "logs:PutLogEvents"
      ],
      "Resource": "arn:aws:logs:*:*:*"
    }
  ]
}`
    }
};

// Global variables for Chart.js instances
let reductionChart = null;
let latencyChartInstance = null;
let accuracyChartInstance = null;

// AWS SDK Lex Client Reference
let lexruntimev2 = null;

// -----------------------------------------------------------------------------
// INITIALIZATION
// -----------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
    initApp();
    setupEventListeners();
    initCharts();
    loadAppointments();
    logSystem("Application UI and local state initialized successfully.");
});

function initApp() {
    // Load state from localStorage if available
    const savedConfig = localStorage.getItem('hospital_chatbot_aws_config');
    if (savedConfig) {
        state.awsConfig = JSON.parse(savedConfig);
        document.getElementById('aws-region').value = state.awsConfig.region || 'us-east-1';
        document.getElementById('aws-cognito-id').value = state.awsConfig.cognitoPoolId || '';
        document.getElementById('aws-bot-id').value = state.awsConfig.botId || '';
        document.getElementById('aws-bot-alias-id').value = state.awsConfig.botAliasId || '';
        
        if (state.awsConfig.isConnected) {
            connectAWS(false); // Connect silently without alerts
        }
    }

    // Populate Lambda code view in simulator
    const codeString = `/**
 * AWS Lambda Function for Hospital Appointment Chatbot Fulfillment
 * Supports Amazon Lex V2 Dialog and Fulfillment Code Hooks.
 */

const DEPARTMENTS = {
    'cardiology': { name: 'Cardiology', doctors: ['Dr. Alan Vance', 'Dr. Sarah Jenkins'] },
    'pediatrics': { name: 'Pediatrics', doctors: ['Dr. Emily Ross', 'Dr. James Carter'] },
    'orthopedics': { name: 'Orthopedics', doctors: ['Dr. Robert Chen', 'Dr. Lisa Davis'] },
    'general medicine': { name: 'General Medicine', doctors: ['Dr. Michael Patel', 'Dr. Sofia Kowalski'] },
    'dermatology': { name: 'Dermatology', doctors: ['Dr. Karen Taylor', 'Dr. David Kim'] }
};

exports.handler = async (event) => {
    console.log('Received Event:', JSON.stringify(event, null, 2));

    const intentName = event.sessionState.intent.name;
    const invocationSource = event.invocationSource;
    const slots = event.sessionState.intent.slots;

    if (intentName === 'BookAppointment') {
        if (invocationSource === 'DialogCodeHook') {
            return validateBookAppointment(slots, event);
        } else if (invocationSource === 'FulfillmentCodeHook') {
            return fulfillBookAppointment(slots, event);
        }
    } else if (intentName === 'SymptomGuidance') {
        return handleSymptomGuidance(slots, event);
    } else if (intentName === 'HospitalRecommendation') {
        return handleHospitalRecommendation(slots, event);
    }
};

function validateBookAppointment(slots, event) {
    const departmentSlot = slots.Department;
    const dateSlot = slots.AppointmentDate;
    const timeSlot = slots.AppointmentTime;

    if (departmentSlot && departmentSlot.value) {
        const deptVal = departmentSlot.value.originalValue.toLowerCase();
        if (!DEPARTMENTS[deptVal]) {
            return elicitSlot(event, 'Department', "We don't have that department. Choose Cardiology, Pediatrics, Orthopedics, General Medicine, or Dermatology.");
        }
    }
    // Date & Time validation...
    return delegate(event);
}`;
    document.getElementById('lambda-code-container').textContent = codeString;
}

// -----------------------------------------------------------------------------
// EVENT LISTENERS Setup
// -----------------------------------------------------------------------------
function setupEventListeners() {
    // Primary tab switches (Patient Portal <=> AWS Console)
    document.querySelectorAll('.main-sidebar .nav-item').forEach(button => {
        button.addEventListener('click', () => {
            const tabId = button.getAttribute('data-tab');
            switchTab(tabId);
        });
    });

    // AWS Inner Sub-tab switches
    document.querySelectorAll('.aws-nav-item').forEach(button => {
        button.addEventListener('click', () => {
            const viewId = button.getAttribute('data-aws-view');
            switchAwsView(viewId);
        });
    });

    // Chatbot UI Toggle
    const chatbotAssistant = document.getElementById('chatbot-assistant');
    const triggerBtn = document.getElementById('chatbot-trigger-btn');
    const closeBtn = document.getElementById('close-chat');
    
    triggerBtn.addEventListener('click', () => {
        chatbotAssistant.classList.remove('collapsed');
        triggerBtn.style.opacity = '0';
        triggerBtn.style.pointerEvents = 'none';
        scrollToLatestMessage();
    });

    closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        chatbotAssistant.classList.add('collapsed');
        triggerBtn.style.opacity = '1';
        triggerBtn.style.pointerEvents = 'all';
    });

    // Chat triggers inside Portal (Hero button)
    document.querySelector('.trigger-chat-btn').addEventListener('click', () => {
        chatbotAssistant.classList.remove('collapsed');
        triggerBtn.style.opacity = '0';
        triggerBtn.style.pointerEvents = 'none';
        scrollToLatestMessage();
    });

    // Send Message Event
    const chatInput = document.getElementById('chat-input');
    const sendBtn = document.getElementById('send-chat-btn');

    chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            submitUserMessage();
        }
    });

    sendBtn.addEventListener('click', () => {
        submitUserMessage();
    });

    // Quick Suggestions Button Clicks
    document.querySelectorAll('.suggestion-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const utterance = btn.getAttribute('data-utterance');
            chatInput.value = utterance;
            submitUserMessage();
        });
    });

    // AWS Configuration toggle
    document.getElementById('toggle-aws-config-btn').addEventListener('click', () => {
        document.getElementById('aws-config-drawer').classList.toggle('collapsed');
    });

    document.getElementById('close-aws-config').addEventListener('click', () => {
        document.getElementById('aws-config-drawer').classList.add('collapsed');
    });

    // AWS Configuration Save/Clear
    document.getElementById('save-aws-config-btn').addEventListener('click', () => {
        saveAWSConfig();
    });

    document.getElementById('clear-aws-config-btn').addEventListener('click', () => {
        clearAWSConfig();
    });

    // AWS Console Actions
    document.getElementById('clear-logs-btn').addEventListener('click', () => {
        document.getElementById('logs-console').innerHTML = `<div class="log-line system-line">[SYSTEM] Logs cleared. Console active.</div>`;
    });

    document.getElementById('clear-db-btn').addEventListener('click', () => {
        state.appointments = [];
        localStorage.setItem('hospital_chatbot_appointments', JSON.stringify([]));
        renderDatabase();
        logSystem("Database cleared by AWS Administrator.");
        updateMetrics();
    });

    document.getElementById('copy-lambda-code-btn').addEventListener('click', () => {
        const text = document.getElementById('lambda-code-container').textContent;
        navigator.clipboard.writeText(text).then(() => {
            alert('Lambda function code copied to clipboard!');
        });
    });

    // IAM Role Tab Switcher
    document.querySelectorAll('.iam-role-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.iam-role-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            
            const role = tab.getAttribute('data-role');
            renderIAMPolicy(role);
        });
    });

    // Schema Accordion Toggles
    document.querySelectorAll('.schema-header').forEach(header => {
        header.addEventListener('click', () => {
            const content = header.nextElementSibling;
            const icon = header.querySelector('i');
            
            if (content.style.display === 'flex') {
                content.style.display = 'none';
                icon.style.transform = 'rotate(0deg)';
            } else {
                content.style.display = 'flex';
                icon.style.transform = 'rotate(180deg)';
            }
        });
    });
}

// -----------------------------------------------------------------------------
// APP TABS & VIEWS SWITCHERS
// -----------------------------------------------------------------------------
function switchTab(tabId) {
    state.activeTab = tabId;
    
    // Update Menu state
    document.querySelectorAll('.main-sidebar .nav-item').forEach(btn => {
        if (btn.getAttribute('data-tab') === tabId) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });

    // Update Tab Display
    document.querySelectorAll('.tab-pane').forEach(pane => {
        if (pane.id === `${tabId}-tab`) {
            pane.classList.add('active');
        } else {
            pane.classList.remove('active');
        }
    });

    if (tabId === 'aws-console') {
        logSystem("Developer switched dashboard view to AWS Management Console.");
        setTimeout(() => {
            if (reductionChart) {
                reductionChart.update();
                latencyChartInstance.update();
                accuracyChartInstance.update();
            }
        }, 150);
    }
}

function switchAwsView(viewId) {
    state.activeAwsView = viewId;

    // Update inner sidebar state
    document.querySelectorAll('.aws-nav-item').forEach(btn => {
        if (btn.getAttribute('data-aws-view') === viewId) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });

    // Update view panels
    document.querySelectorAll('.aws-view').forEach(panel => {
        if (panel.id === `aws-${viewId}-view`) {
            panel.classList.add('active');
        } else {
            panel.classList.remove('active');
        }
    });

    // Update breadcrumb text
    const services = {
        lex: "Amazon Lex",
        lambda: "AWS Lambda",
        cloudwatch: "CloudWatch Logs & Metrics",
        iam: "IAM Policies"
    };
    document.getElementById('active-aws-service').textContent = services[viewId];
    logSystem(`Cloud Console: Opened ${services[viewId]} dashboard.`);
}

// -----------------------------------------------------------------------------
// CHAT BOT CORE FUNCTIONALITY
// -----------------------------------------------------------------------------
function submitUserMessage() {
    const chatInput = document.getElementById('chat-input');
    const text = chatInput.value.trim();
    if (!text) return;

    // Append user bubble
    appendMessage('user', text);
    chatInput.value = '';

    // Scroll to bottom
    scrollToLatestMessage();

    // Show bot thinking loader
    const loaderId = appendLoader();

    // Calculate simulated network latency (100 - 300ms if simulator, 400 - 1000ms if real AWS)
    const latency = state.awsConfig.isConnected 
        ? Math.floor(400 + Math.random() * 600) 
        : Math.floor(120 + Math.random() * 180);

    const startTime = Date.now();

    setTimeout(() => {
        // Remove typing indicator
        removeLoader(loaderId);

        if (state.awsConfig.isConnected) {
            // Process message via Amazon Lex V2 SDK
            processAwsLexMessage(text, startTime);
        } else {
            // Process message via client-side NLU & Lambda Simulator
            processSimulatedLexMessage(text, startTime);
        }
    }, latency);
}

function appendMessage(sender, text, requestAttributes = null) {
    const chatMessages = document.getElementById('chat-messages');
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${sender}-message`;
    
    // Construct bubble contents
    let bubbleHtml = `<div class="message-bubble">${text}</div>`;
    
    // If confirmation attributes are returned, show booking summary card!
    if (requestAttributes && requestAttributes.confirmationId) {
        bubbleHtml += `
            <div class="interactive-card">
                <div class="card-header-med">Appointment Confirmed</div>
                <div class="card-body-med">
                    <div class="card-field"><span>ID:</span> <strong>${requestAttributes.confirmationId}</strong></div>
                    <div class="card-field"><span>Patient:</span> <strong>${requestAttributes.patientName}</strong></div>
                    <div class="card-field"><span>Dept:</span> <strong>${requestAttributes.department}</strong></div>
                    <div class="card-field"><span>Doctor:</span> <strong>${requestAttributes.doctorName}</strong></div>
                    <div class="card-field"><span>Time:</span> <strong>${requestAttributes.appointmentDate} at ${requestAttributes.appointmentTime}</strong></div>
                </div>
            </div>
        `;
    }

    // Add time stamp
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    bubbleHtml += `<span class="message-time">${timeStr}</span>`;

    messageDiv.innerHTML = bubbleHtml;
    chatMessages.appendChild(messageDiv);
    scrollToLatestMessage();
}

function appendLoader() {
    const chatMessages = document.getElementById('chat-messages');
    const loaderDiv = document.createElement('div');
    const id = 'loader-' + Date.now();
    loaderDiv.id = id;
    loaderDiv.className = 'message bot-message';
    loaderDiv.innerHTML = `
        <div class="message-bubble">
            <div class="loading-dots">
                <span></span>
                <span></span>
                <span></span>
            </div>
        </div>
    `;
    chatMessages.appendChild(loaderDiv);
    scrollToLatestMessage();
    return id;
}

function removeLoader(id) {
    const loader = document.getElementById(id);
    if (loader) loader.remove();
}

function scrollToLatestMessage() {
    const chatMessages = document.getElementById('chat-messages');
    chatMessages.scrollTop = chatMessages.scrollHeight;
}

// -----------------------------------------------------------------------------
// AWS LEX V2 SDK INTEGRATION (PRODUCTION MODE)
// -----------------------------------------------------------------------------
function processAwsLexMessage(text, startTime) {
    if (!lexruntimev2) {
        appendMessage('bot', "AWS client not initialized. Please check your credentials in the AWS tab.");
        return;
    }

    const params = {
        botId: state.awsConfig.botId,
        botAliasId: state.awsConfig.botAliasId,
        localeId: 'en_US',
        sessionId: state.sessionId,
        text: text
    };

    // Logging the request structure
    logAwsRequest("lexv2:RecognizeText", params);

    lexruntimev2.recognizeText(params, (err, data) => {
        const latency = Date.now() - startTime;
        recordMetric(latency, err ? 0 : 1);

        if (err) {
            console.error(err);
            logAwsError("lexv2:RecognizeText", err);
            appendMessage('bot', "I encountered an error connecting to the AWS Lex service. Please verify Cognito Roles, IAM Policies, and network settings in CloudWatch logs.");
            return;
        }

        logAwsResponse("lexv2:RecognizeText", data);

        // Update real NLU Inspector
        updateNluInspector(
            data.sessionState.intent.name,
            data.interpretations && data.interpretations[0] ? data.interpretations[0].nluConfidence : 1.0,
            data.sessionState.intent.slots,
            data.sessionState.dialogAction.slotToElicit
        );

        // If intent has been fulfilled by Lambda
        if (data.sessionState.intent.state === 'Fulfilled') {
            logSystem(`Fulfillment execution success. Intent: ${data.sessionState.intent.name}`);
            
            // Extract custom parameters returned by Lambda function (requestAttributes)
            const attributes = data.requestAttributes || {};
            
            if (data.sessionState.intent.name === 'BookAppointment' && attributes.confirmationId) {
                // Save appointment locally to show in DynamoDB simulator
                const newBooking = {
                    confirmationId: attributes.confirmationId,
                    patientName: attributes.patientName,
                    department: attributes.department,
                    doctor: attributes.doctorName,
                    dateTime: `${attributes.appointmentDate} at ${attributes.appointmentTime}`,
                    status: 'Active'
                };
                saveAppointment(newBooking);
                logSystem(`DynamoDB: Saved appointment ${attributes.confirmationId} for user ${attributes.patientName}.`);
            }
        }

        // Render response messages
        if (data.messages && data.messages.length > 0) {
            data.messages.forEach(msg => {
                appendMessage('bot', msg.content, data.requestAttributes);
            });
        } else {
            appendMessage('bot', "Lex processed the message but returned no response bubble.");
        }
    });
}

// -----------------------------------------------------------------------------
// LOCAL NLU & LAMBDA SIMULATION (DEMO MODE)
// -----------------------------------------------------------------------------
function processSimulatedLexMessage(text, startTime) {
    const textLower = text.toLowerCase();
    
    // NLU Step 1: Detect Intent if none is active
    if (!state.nlu.activeIntent) {
        if (textLower.includes('book') || textLower.includes('appointment') || textLower.includes('schedule') || textLower.includes('slot') || textLower.includes('doctor') || textLower.includes('consultation')) {
            state.nlu.activeIntent = 'BookAppointment';
            state.nlu.slots = { PatientName: null, Department: null, DoctorName: null, AppointmentDate: null, AppointmentTime: null };
            state.nlu.slotToElicit = 'PatientName'; // Start eliciting name
            state.nlu.dialogState = 'InProgress';
            logLexNluMatch('BookAppointment', 0.96, state.nlu.slots);
        } else if (textLower.includes('symptom') || textLower.includes('pain') || textLower.includes('sick') || textLower.includes('feel') || textLower.includes('hurt') || textLower.includes('ache') || textLower.includes('fever') || textLower.includes('cough')) {
            state.nlu.activeIntent = 'SymptomGuidance';
            state.nlu.slots = { Symptom: null };
            state.nlu.slotToElicit = 'Symptom';
            state.nlu.dialogState = 'InProgress';
            logLexNluMatch('SymptomGuidance', 0.94, state.nlu.slots);
        } else if (textLower.includes('hospital') || textLower.includes('clinic') || textLower.includes('recommend') || textLower.includes('where') || textLower.includes('near')) {
            state.nlu.activeIntent = 'HospitalRecommendation';
            state.nlu.slots = { Location: null };
            state.nlu.slotToElicit = 'Location';
            state.nlu.dialogState = 'InProgress';
            logLexNluMatch('HospitalRecommendation', 0.92, state.nlu.slots);
        } else {
            // Fallback
            const latency = Date.now() - startTime;
            recordMetric(latency, 1);
            updateNluInspector('FallbackIntent', 1.0, {}, null);
            logLexNluMatch('FallbackIntent', 1.0, {});
            appendMessage('bot', "I'm sorry, I didn't quite catch that. Would you like to: 1) Book an appointment, 2) Check your symptoms, or 3) Find nearby hospitals?");
            return;
        }
    }

    // NLU Step 2: Slot Elicitation logic
    const currentIntent = state.nlu.activeIntent;
    
    if (currentIntent === 'BookAppointment') {
        const slot = state.nlu.slotToElicit;
        
        // Populate slot based on user answer
        if (slot === 'PatientName') {
            state.nlu.slots.PatientName = text; // Take raw message as name
            state.nlu.slotToElicit = 'Department';
            logLexSlotElicit('PatientName', text);
        } 
        else if (slot === 'Department') {
            const matchedDept = Object.keys(DEPARTMENTS).find(k => textLower.includes(k));
            if (matchedDept) {
                state.nlu.slots.Department = DEPARTMENTS[matchedDept].name;
                state.nlu.slotToElicit = 'DoctorName';
                logLexSlotElicit('Department', DEPARTMENTS[matchedDept].name);
            } else {
                appendMessage('bot', "We don't have that department. Please select Cardiology, Pediatrics, Orthopedics, General Medicine, or Dermatology.");
                return;
            }
        } 
        else if (slot === 'DoctorName') {
            if (textLower.includes('assign') || textLower.includes('auto') || textLower.includes('no') || textLower.includes('any')) {
                state.nlu.slots.DoctorName = 'Assign Automatically';
                state.nlu.slotToElicit = 'AppointmentDate';
                logLexSlotElicit('DoctorName', 'Assign Automatically');
            } else {
                // Try matching doctor name
                const currentDeptKey = state.nlu.slots.Department.toLowerCase();
                const availableDoctors = DEPARTMENTS[currentDeptKey].doctors;
                const matchedDoc = availableDoctors.find(d => textLower.includes(d.toLowerCase().replace('dr. ', '')));
                if (matchedDoc) {
                    state.nlu.slots.DoctorName = matchedDoc;
                    state.nlu.slotToElicit = 'AppointmentDate';
                    logLexSlotElicit('DoctorName', matchedDoc);
                } else {
                    appendMessage('bot', `Please select one of the available doctors for ${state.nlu.slots.Department}: ${availableDoctors.join(', ')}. Alternatively, say 'Assign Automatically'.`);
                    return;
                }
            }
        } 
        else if (slot === 'AppointmentDate') {
            // Check validation (regex date YYYY-MM-DD or relative like "tomorrow", "today")
            let dateVal = null;
            const today = new Date();
            today.setHours(0, 0, 0, 0);

            if (textLower.includes('today')) {
                dateVal = today.toISOString().split('T')[0];
            } else if (textLower.includes('tomorrow')) {
                const tomorrow = new Date(today);
                tomorrow.setDate(today.getDate() + 1);
                dateVal = tomorrow.toISOString().split('T')[0];
            } else {
                // Try reading date YYYY-MM-DD
                const match = text.match(/\d{4}-\d{2}-\d{2}/);
                if (match) {
                    dateVal = match[0];
                } else {
                    // Try parsing raw date
                    const parsed = Date.parse(text);
                    if (!isNaN(parsed)) {
                        dateVal = new Date(parsed).toISOString().split('T')[0];
                    }
                }
            }

            if (dateVal) {
                const appDate = new Date(dateVal);
                if (appDate < today) {
                    logLambdaValidationError("AppointmentDate", dateVal, "Past date not allowed");
                    appendMessage('bot', "Appointments cannot be booked in the past. Please enter today's date or a future date (e.g. YYYY-MM-DD or 'tomorrow').");
                    return;
                }
                state.nlu.slots.AppointmentDate = dateVal;
                state.nlu.slotToElicit = 'AppointmentTime';
                logLexSlotElicit('AppointmentDate', dateVal);
            } else {
                appendMessage('bot', "Please enter a valid date in the format YYYY-MM-DD (e.g., 2026-06-08) or write 'tomorrow'.");
                return;
            }
        } 
        else if (slot === 'AppointmentTime') {
            // Check operating hours validation
            let timeVal = null;
            const match = text.match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i);
            
            if (match) {
                let hour = parseInt(match[1]);
                const minute = match[2];
                const ampm = match[3] ? match[3].toLowerCase() : '';
                
                if (ampm === 'pm' && hour < 12) hour += 12;
                if (ampm === 'am' && hour === 12) hour = 0;
                
                timeVal = `${hour.toString().padStart(2, '0')}:${minute}`;
            } else {
                // Try direct military hour reading
                const directMatch = text.match(/^(\d{2}):(\d{2})$/);
                if (directMatch) timeVal = text;
            }

            if (timeVal) {
                const hour = parseInt(timeVal.split(':')[0]);
                if (hour < 9 || hour >= 17) {
                    logLambdaValidationError("AppointmentTime", timeVal, "Outside operating hours (9 AM - 5 PM)");
                    appendMessage('bot', "Our operating hours are 9:00 AM to 5:00 PM. Please enter a time within these hours (e.g., '10:00 AM' or '14:30').");
                    return;
                }
                state.nlu.slots.AppointmentTime = timeVal;
                state.nlu.slotToElicit = null; // Fully elicited!
                logLexSlotElicit('AppointmentTime', timeVal);
            } else {
                appendMessage('bot', "Please enter a valid time (e.g., '10:30 AM' or '15:00').");
                return;
            }
        }

        // Render Inspector
        updateNluInspector('BookAppointment', 0.96, state.nlu.slots, state.nlu.slotToElicit);

        // NLU Step 3: Prompt Next question or fulfill
        if (state.nlu.slotToElicit) {
            const nextSlot = state.nlu.slotToElicit;
            const prompts = {
                Department: `Hi ${state.nlu.slots.PatientName}, which department would you like to visit? Cardiology, Pediatrics, Orthopedics, General Medicine, or Dermatology?`,
                DoctorName: `Do you have a preferred doctor in the ${state.nlu.slots.Department} department? Available: ${DEPARTMENTS[state.nlu.slots.Department.toLowerCase()].doctors.join(', ')}. Write 'Assign Automatically' if you don't mind.`,
                AppointmentDate: "What date would you like to schedule the appointment? (Write 'tomorrow' or format as YYYY-MM-DD)",
                AppointmentTime: "What time would you prefer? (Operating hours: 9 AM - 5 PM)"
            };
            appendMessage('bot', prompts[nextSlot]);
        } else {
            // Perform FULFILLMENT
            triggerSimulatedFulfillment(startTime);
        }
    } 
    else if (currentIntent === 'SymptomGuidance') {
        state.nlu.slots.Symptom = text;
        logLexSlotElicit('Symptom', text);
        updateNluInspector('SymptomGuidance', 0.94, state.nlu.slots, null);
        
        triggerSimulatedFulfillment(startTime);
    } 
    else if (currentIntent === 'HospitalRecommendation') {
        state.nlu.slots.Location = text;
        logLexSlotElicit('Location', text);
        updateNluInspector('HospitalRecommendation', 0.92, state.nlu.slots, null);
        
        triggerSimulatedFulfillment(startTime);
    }
}

function triggerSimulatedFulfillment(startTime) {
    const currentIntent = state.nlu.activeIntent;
    
    // Log Lambda function invocation
    logLambdaInvoke(currentIntent, state.nlu.slots);

    setTimeout(() => {
        let botResponse = "";
        let requestAttributes = null;

        if (currentIntent === 'BookAppointment') {
            const name = state.nlu.slots.PatientName;
            const dept = state.nlu.slots.Department;
            const date = state.nlu.slots.AppointmentDate;
            const time = state.nlu.slots.AppointmentTime;
            const doctor = state.nlu.slots.DoctorName === 'Assign Automatically' 
                ? DEPARTMENTS[dept.toLowerCase()].doctors[0] 
                : state.nlu.slots.DoctorName;

            const confId = 'APT-' + Math.floor(100000 + Math.random() * 900000);
            
            // Output summary parameters for confirmation card
            requestAttributes = {
                confirmationId: confId,
                patientName: name,
                department: dept,
                doctorName: doctor,
                appointmentDate: date,
                appointmentTime: time
            };

            botResponse = `Thanks ${name}. Your appointment in the ${dept} department with ${doctor} is successfully booked for ${date} at ${time}. Your confirmation reference is ${confId}.`;

            // Save to database
            const booking = {
                confirmationId: confId,
                patientName: name,
                department: dept,
                doctor: doctor,
                dateTime: `${date} at ${time}`,
                status: 'Active'
            };
            saveAppointment(booking);
            state.metrics.automatedBookings++;
            logSystem(`DynamoDB: Saved appointment ${confId} via simulated Lambda callback.`);
        } 
        else if (currentIntent === 'SymptomGuidance') {
            const symptom = state.nlu.slots.Symptom.toLowerCase();
            let recommendedDeptKey = null;

            for (const [key, value] of Object.entries(SYMPTOM_MAP)) {
                if (symptom.includes(key)) {
                    recommendedDeptKey = value;
                    break;
                }
            }

            if (recommendedDeptKey) {
                const deptObj = DEPARTMENTS[recommendedDeptKey];
                botResponse = `Based on your symptoms, we suggest visiting our ${deptObj.name} department. Recommended doctors are ${deptObj.doctors.join(', ')}. Would you like to schedule an appointment?`;
            } else {
                botResponse = "I couldn't map those symptoms directly to one of our specialty clinics. We suggest scheduling an initial consultation in General Medicine. Would you like to book one?";
            }
        } 
        else if (currentIntent === 'HospitalRecommendation') {
            const location = state.nlu.slots.Location;
            const list = HOSPITALS.map((h, i) => `${i+1}. ${h.name} (${h.address}, Rating: ${h.rating}/5)`).join('\n');
            botResponse = `Here are the top hospitals recommended in the ${location} area:\n\n${list}\n\nWould you like me to guide you on booking at one of these facilities?`;
        }

        // Render response
        appendMessage('bot', botResponse, requestAttributes);
        
        // Log Lambda Response
        logLambdaResponse(currentIntent, 'Fulfilled', requestAttributes);

        // Reset dialog NLU states
        state.nlu.activeIntent = null;
        state.nlu.slotToElicit = null;
        state.nlu.slots = {};
        state.nlu.dialogState = 'Fulfilled';

        const latency = Date.now() - startTime;
        recordMetric(latency, 1);
    }, 200);
}

// -----------------------------------------------------------------------------
// DYNAMODB MOCK DATABASE CONTROLLER
// -----------------------------------------------------------------------------
function loadAppointments() {
    const data = localStorage.getItem('hospital_chatbot_appointments');
    if (data) {
        state.appointments = JSON.parse(data);
    } else {
        // Seed some data
        state.appointments = [
            { confirmationId: 'APT-104928', patientName: 'John Doe', department: 'Cardiology', doctor: 'Dr. Alan Vance', dateTime: '2026-06-10 at 10:00', status: 'Active' },
            { confirmationId: 'APT-592817', patientName: 'Jane Smith', department: 'Pediatrics', doctor: 'Dr. Emily Ross', dateTime: '2026-06-11 at 14:00', status: 'Active' }
        ];
        localStorage.setItem('hospital_chatbot_appointments', JSON.stringify(state.appointments));
    }
    
    // Set current metrics based on loaded data
    state.metrics.automatedBookings = state.appointments.length;
    state.metrics.manualBookings = 15; // Simulated historical baseline
    
    renderDatabase();
}

function saveAppointment(booking) {
    state.appointments.push(booking);
    localStorage.setItem('hospital_chatbot_appointments', JSON.stringify(state.appointments));
    renderDatabase();
    updateMetrics();
}

function renderDatabase() {
    const tbody = document.getElementById('db-table-body');
    if (state.appointments.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="text-center">No bookings registered yet.</td></tr>`;
        return;
    }

    let rowsHtml = '';
    state.appointments.forEach(app => {
        rowsHtml += `
            <tr>
                <td class="font-mono">${app.confirmationId}</td>
                <td><strong>${app.patientName}</strong></td>
                <td>${app.department}</td>
                <td>${app.doctor}</td>
                <td>${app.dateTime}</td>
                <td><span class="slot-status-pill ${app.status === 'Active' ? 'filled' : 'missing'}">${app.status}</span></td>
            </tr>
        `;
    });
    tbody.innerHTML = rowsHtml;
}

// -----------------------------------------------------------------------------
// CLOUDWATCH LOGGING & SIMULATION WRAPPERS
// -----------------------------------------------------------------------------
function logSystem(message) {
    writeLogLine("system", `[SYSTEM] ${new Date().toISOString()} - ${message}`);
}

function logLexNluMatch(intentName, confidence, slots) {
    writeLogLine("info", `[LEX-NLU] Intent matched: "${intentName}" | Confidence: ${confidence.toFixed(2)}`);
    writeLogLine("payload", `Parameters: ${JSON.stringify(slots)}`);
}

function logLexSlotElicit(slotName, value) {
    writeLogLine("info", `[LEX-NLU] Slot elicited: "${slotName}" assigned value "${value}"`);
}

function logLambdaInvoke(intentName, slots) {
    writeLogLine("warn", `[LAMBDA] Invoking function "hospital-chatbot-fulfillment" - Source: "FulfillmentCodeHook"`);
    writeLogLine("payload", `Event Payload: ${JSON.stringify({
        sessionState: { intent: { name: intentName, slots: slots } },
        invocationSource: 'FulfillmentCodeHook'
    }, null, 2)}`);
}

function logLambdaValidationError(slotName, value, errorMsg) {
    writeLogLine("error", `[LAMBDA-VALIDATION] Error on slot "${slotName}" value "${value}": ${errorMsg}`);
    writeLogLine("warn", `[LEX-NLU] DialogAction: ElicitSlot for "${slotName}" due to Lambda validation failure.`);
}

function logLambdaResponse(intentName, state, requestAttributes) {
    writeLogLine("system", `[LAMBDA] Invocation success. Response Status: ${state}`);
    writeLogLine("payload", `Return Payload: ${JSON.stringify({
        sessionState: { dialogAction: { type: 'Close' }, intent: { name: intentName, state: state } },
        requestAttributes: requestAttributes
    }, null, 2)}`);
}

function logAwsRequest(action, params) {
    writeLogLine("info", `[AWS-SDK-REQ] Sending Request: ${action}`);
    writeLogLine("payload", JSON.stringify(params, null, 2));
}

function logAwsResponse(action, data) {
    writeLogLine("system", `[AWS-SDK-RES] Received Response from: ${action}`);
    writeLogLine("payload", JSON.stringify(data, null, 2));
}

function logAwsError(action, err) {
    writeLogLine("error", `[AWS-SDK-ERROR] API Call Failed: ${action} | Code: ${err.code} | Message: ${err.message}`);
    writeLogLine("warn", `[IAM-CHECK] Checking if active credentials possess 'lex:RecognizeText' policies.`);
}

function writeLogLine(type, text) {
    const consoleLogs = document.getElementById('logs-console');
    if (!consoleLogs) return;

    const line = document.createElement('div');
    line.className = `log-line ${type}-line`;
    line.textContent = text;
    consoleLogs.appendChild(line);

    // Auto-scroll log console
    consoleLogs.scrollTop = consoleLogs.scrollHeight;
}

// -----------------------------------------------------------------------------
// METRICS AND CHARTING (CLOUDWATCH)
// -----------------------------------------------------------------------------
function initCharts() {
    // 1. Manual Scheduling Reduced Chart (Doughnut)
    const ctxReduction = document.getElementById('manualReductionChart').getContext('2d');
    reductionChart = new Chart(ctxReduction, {
        type: 'doughnut',
        data: {
            labels: ['Automated Appointments', 'Manual Bookings (Baseline)'],
            datasets: [{
                data: [state.metrics.automatedBookings, state.metrics.manualBookings],
                backgroundColor: ['#ff9900', '#353f47'],
                borderColor: '#16191f',
                borderWidth: 2
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            cutout: '70%'
        }
    });

    // Seed some latency measurements
    state.metrics.latencies = [140, 155, 120, 145, 160, 130, 142];

    // 2. Latency Chart (Line)
    const ctxLatency = document.getElementById('latencyChart').getContext('2d');
    latencyChartInstance = new Chart(ctxLatency, {
        type: 'line',
        data: {
            labels: ['1', '2', '3', '4', '5', '6', '7'],
            datasets: [{
                label: 'Latency (ms)',
                data: state.metrics.latencies,
                borderColor: '#34d399',
                backgroundColor: 'rgba(52, 211, 153, 0.1)',
                borderWidth: 2,
                fill: true,
                tension: 0.3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { display: false },
                y: { grid: { color: '#282f37' }, ticks: { color: '#95a5a6', font: { size: 9 } } }
            }
        }
    });

    // 3. Accuracy Chart (Bar)
    const ctxAccuracy = document.getElementById('accuracyChart').getContext('2d');
    accuracyChartInstance = new Chart(ctxAccuracy, {
        type: 'bar',
        data: {
            labels: ['Book', 'Symptom', 'Hospital', 'Fallback'],
            datasets: [{
                label: 'Hits',
                data: [5, 3, 2, 0],
                backgroundColor: '#06b6d4',
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { ticks: { color: '#95a5a6', font: { size: 9 } } },
                y: { grid: { color: '#282f37' }, ticks: { color: '#95a5a6', font: { size: 9 } } }
            }
        }
    });

    updateMetrics();
}

function recordMetric(latency, successFlag) {
    state.metrics.totalRequests++;
    if (successFlag === 0) state.metrics.failedRequests++;
    
    // Add latency entry
    state.metrics.latencies.push(latency);
    if (state.metrics.latencies.length > 10) state.metrics.latencies.shift();

    updateMetrics();
}

function updateMetrics() {
    if (!reductionChart) return;

    // Recalculate reduction percentage
    // Let's calculate the ratio of Automated / Total. Total = Automated + Manual (Baseline)
    const auto = state.appointments.length;
    const manualBaseline = 15; 
    const total = auto + manualBaseline;
    const percentReduced = Math.round((auto / total) * 100);

    document.getElementById('automation-percent').textContent = `${percentReduced}%`;
    document.getElementById('automation-percent').style.color = percentReduced >= 40 ? '#34d399' : '#ff9900';

    // Update charts data
    reductionChart.data.datasets[0].data = [auto, manualBaseline];
    reductionChart.update();

    latencyChartInstance.data.datasets[0].data = state.metrics.latencies;
    latencyChartInstance.data.labels = Array.from({ length: state.metrics.latencies.length }, (_, i) => (i + 1).toString());
    latencyChartInstance.update();

    // Increment simulated accuracy hits slightly
    if (state.nlu.activeIntent) {
        let idx = -1;
        if (state.nlu.activeIntent === 'BookAppointment') idx = 0;
        else if (state.nlu.activeIntent === 'SymptomGuidance') idx = 1;
        else if (state.nlu.activeIntent === 'HospitalRecommendation') idx = 2;
        
        if (idx !== -1) {
            accuracyChartInstance.data.datasets[0].data[idx]++;
            accuracyChartInstance.update();
        }
    }
}

// -----------------------------------------------------------------------------
// NLU INSPECTOR UI UPDATE
// -----------------------------------------------------------------------------
function updateNluInspector(intent, confidence, slots, slotToElicit) {
    document.getElementById('nlu-detected-intent').textContent = intent || 'None';
    document.getElementById('nlu-confidence').textContent = confidence ? confidence.toFixed(2) : '0.00';

    const tbody = document.getElementById('slot-tracker-body');
    if (!intent || Object.keys(slots).length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center">No active booking session. Say "book appointment" in the chat.</td></tr>`;
        return;
    }

    let rowsHtml = '';
    
    // List of slot keys depends on intent
    let slotKeys = [];
    if (intent === 'BookAppointment') {
        slotKeys = ['PatientName', 'Department', 'DoctorName', 'AppointmentDate', 'AppointmentTime'];
    } else if (intent === 'SymptomGuidance') {
        slotKeys = ['Symptom'];
    } else if (intent === 'HospitalRecommendation') {
        slotKeys = ['Location'];
    }

    slotKeys.forEach(key => {
        const slotData = slots[key];
        // In real SDK, slot values are in structure slotData.value.interpretedValue
        // In simulated, we put value directly in slots[key]
        let valText = '-';
        let statusClass = 'missing';
        let statusText = 'Required (Missing)';

        if (slotData) {
            valText = typeof slotData === 'object' && slotData.value ? slotData.value.interpretedValue : slotData;
            statusClass = 'filled';
            statusText = 'Filled';
        } else {
            if (key === 'DoctorName') {
                statusText = 'Optional (Eliciting)';
                statusClass = 'missing';
            } else if (key === slotToElicit) {
                statusText = 'Eliciting';
                statusClass = 'missing';
            }
        }

        const slotTypes = {
            PatientName: 'AMAZON.Name',
            Department: 'HospitalDepartment',
            DoctorName: 'DoctorName',
            AppointmentDate: 'AMAZON.Date',
            AppointmentTime: 'AMAZON.Time',
            Symptom: 'AMAZON.FreeFormInput',
            Location: 'AMAZON.FreeFormInput'
        };

        rowsHtml += `
            <tr>
                <td><strong>${key}</strong></td>
                <td class="font-mono">${slotTypes[key]}</td>
                <td>${key !== 'DoctorName' ? 'Yes' : 'No'}</td>
                <td class="font-mono">${valText}</td>
                <td><span class="slot-status-pill ${statusClass}">${statusText}</span></td>
            </tr>
        `;
    });

    tbody.innerHTML = rowsHtml;
}

// -----------------------------------------------------------------------------
// AWS CREDENTIALS MANAGER
// -----------------------------------------------------------------------------
function saveAWSConfig() {
    const region = document.getElementById('aws-region').value.trim();
    const cognitoPoolId = document.getElementById('aws-cognito-id').value.trim();
    const botId = document.getElementById('aws-bot-id').value.trim();
    const botAliasId = document.getElementById('aws-bot-alias-id').value.trim();

    if (!region || !cognitoPoolId || !botId || !botAliasId) {
        showAwsStatus("All AWS parameters must be completed to connect.", "error");
        return;
    }

    state.awsConfig = {
        region,
        cognitoPoolId,
        botId,
        botAliasId,
        isConnected: false
    };

    connectAWS(true);
}

function connectAWS(showAlert) {
    try {
        logSystem(`Connecting AWS: Region: ${state.awsConfig.region} | Pool: ${state.awsConfig.cognitoPoolId}`);

        // Initialize AWS SDK configuration
        AWS.config.region = state.awsConfig.region;
        AWS.config.credentials = new AWS.CognitoIdentityCredentials({
            IdentityPoolId: state.awsConfig.cognitoPoolId
        });

        // Instantiate Lex Client
        lexruntimev2 = new AWS.LexRuntimeV2();

        state.awsConfig.isConnected = true;
        localStorage.setItem('hospital_chatbot_aws_config', JSON.stringify(state.awsConfig));

        // Update badges
        const badge = document.getElementById('current-mode-badge');
        badge.textContent = "Production";
        badge.className = "mode-badge aws";

        showAwsStatus("Successfully connected to AWS Lex. Chatbot now operating in AWS Production Mode.", "success");
        logSystem("AWS credentials connected. Lex client instances successfully created.");
        
        if (showAlert) alert("AWS Lex integration enabled! All chats will now invoke your real AWS Lex bot.");

        // Collapse config drawer
        document.getElementById('aws-config-drawer').classList.add('collapsed');
    } catch (err) {
        console.error(err);
        showAwsStatus(`Failed to connect AWS SDK: ${err.message}`, "error");
        logAwsError("AWS-SDK-INIT", err);
    }
}

function clearAWSConfig() {
    state.awsConfig = {
        region: 'us-east-1',
        cognitoPoolId: '',
        botId: '',
        botAliasId: '',
        isConnected: false
    };
    lexruntimev2 = null;
    localStorage.removeItem('hospital_chatbot_aws_config');

    // Reset inputs
    document.getElementById('aws-cognito-id').value = '';
    document.getElementById('aws-bot-id').value = '';
    document.getElementById('aws-bot-alias-id').value = '';

    // Update badges
    const badge = document.getElementById('current-mode-badge');
    badge.textContent = "Simulation";
    badge.className = "mode-badge simulated";

    showAwsStatus("Disconnected. System returned to offline Simulation Mode.", "success");
    logSystem("AWS credentials disconnected. Returned to local simulation NLU & Lambda.");
}

function showAwsStatus(msg, type) {
    const statusDiv = document.getElementById('aws-connection-status');
    statusDiv.textContent = msg;
    statusDiv.className = `connection-status-msg ${type}`;
}

// -----------------------------------------------------------------------------
// IAM POLICY VIEW CONTROLLER
// -----------------------------------------------------------------------------
function renderIAMPolicy(role) {
    const policy = IAM_POLICIES[role];
    document.getElementById('iam-policy-title').textContent = policy.title;
    document.getElementById('iam-json-container').textContent = policy.json;

    // Render visual pills
    const pillContainer = document.getElementById('permission-pill-container');
    let pillsHtml = '';
    policy.pills.forEach(p => {
        pillsHtml += `<span class="permission-pill allow"><i class="fa-solid fa-check"></i> ${p}</span>`;
    });
    pillContainer.innerHTML = pillsHtml;

    logSystem(`IAM Console: Inspected policy details for role: ${role}`);
}
