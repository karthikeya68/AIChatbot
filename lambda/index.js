/**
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

const SYMPTOM_MAP = {
    'chest': 'cardiology',
    'heart': 'cardiology',
    'breath': 'cardiology',
    'child': 'pediatrics',
    'baby': 'pediatrics',
    'fever': 'general medicine',
    'cough': 'general medicine',
    'cold': 'general medicine',
    'flu': 'general medicine',
    'headache': 'general medicine',
    'bone': 'orthopedics',
    'joint': 'orthopedics',
    'back': 'orthopedics',
    'knee': 'orthopedics',
    'skin': 'dermatology',
    'rash': 'dermatology',
    'acne': 'dermatology',
    'hair': 'dermatology'
};

const HOSPITALS = [
    { name: 'City Central Hospital', address: '123 Health Ave, Metro City', rating: '4.8' },
    { name: 'St. Jude General Hospital', address: '567 Wellness Blvd, Metro City', rating: '4.6' },
    { name: 'Mercy Medical Clinic', address: '789 Care Rd, North Suburbs', rating: '4.5' }
];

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

    // Default Fallback
    return close(event, 'Fulfilled', 'I received your request, but I am not sure how to fulfill it yet.');
};

/**
 * Validation logic for booking appointments.
 */
function validateBookAppointment(slots, event) {
    const departmentSlot = slots.Department;
    const dateSlot = slots.AppointmentDate;
    const timeSlot = slots.AppointmentTime;

    // Validate Department
    if (departmentSlot && departmentSlot.value) {
        const deptVal = departmentSlot.value.originalValue.toLowerCase();
        const matchedDeptKey = Object.keys(DEPARTMENTS).find(k => k === deptVal || DEPARTMENTS[k].name.toLowerCase() === deptVal);
        if (!matchedDeptKey) {
            return elicitSlot(event, 'Department', `We don't have a ${departmentSlot.value.originalValue} department. We have Cardiology, Pediatrics, Orthopedics, General Medicine, and Dermatology. Which one would you prefer?`);
        }
    }

    // Validate Date
    if (dateSlot && dateSlot.value) {
        const appointmentDate = new Date(dateSlot.value.interpretedValue);
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (appointmentDate < today) {
            return elicitSlot(event, 'AppointmentDate', 'Appointments cannot be booked in the past. Please select a date starting today or in the future.');
        }
    }

    // Validate Time
    if (timeSlot && timeSlot.value) {
        const timeStr = timeSlot.value.interpretedValue; // Expected HH:MM
        const [hours, minutes] = timeStr.split(':').map(Number);
        
        if (hours < 9 || hours >= 17) {
            return elicitSlot(event, 'AppointmentTime', 'Our clinic operating hours are between 9:00 AM and 5:00 PM. Please choose another time.');
        }
    }

    // Everything is valid, delegate to Lex for slot elicitation/confirmation
    return delegate(event);
}

/**
 * Fulfillment logic for booking appointments.
 */
function fulfillBookAppointment(slots, event) {
    const name = slots.PatientName.value.interpretedValue;
    const dept = slots.Department.value.interpretedValue;
    const date = slots.AppointmentDate.value.interpretedValue;
    const time = slots.AppointmentTime.value.interpretedValue;
    const doctor = slots.DoctorName && slots.DoctorName.value ? slots.DoctorName.value.interpretedValue : 'Assign Automatically';

    const confirmationId = 'APT-' + Math.floor(100000 + Math.random() * 900000);

    const message = `Thank you ${name}. Your appointment for ${dept} with ${doctor} has been booked successfully on ${date} at ${time}. Your booking confirmation ID is ${confirmationId}.`;

    return close(event, 'Fulfilled', message, {
        confirmationId,
        patientName: name,
        department: dept,
        appointmentDate: date,
        appointmentTime: time,
        doctorName: doctor
    });
}

/**
 * Handle Symptom Guidance
 */
function handleSymptomGuidance(slots, event) {
    const symptomSlot = slots.Symptom;
    if (!symptomSlot || !symptomSlot.value) {
        return elicitSlot(event, 'Symptom', 'Please describe your main symptoms so I can recommend the right department.');
    }

    const symptomText = symptomSlot.value.interpretedValue.toLowerCase();
    let recommendedDept = null;

    for (const [key, value] of Object.entries(SYMPTOM_MAP)) {
        if (symptomText.includes(key)) {
            recommendedDept = DEPARTMENTS[value];
            break;
        }
    }

    if (recommendedDept) {
        const doctorsList = recommendedDept.doctors.join(', ');
        const message = `Based on your symptoms, we recommend our ${recommendedDept.name} department. Available doctors are ${doctorsList}. Would you like to book an appointment with them?`;
        
        // Save recommended department as a session attribute
        const sessionAttributes = event.sessionState.sessionAttributes || {};
        sessionAttributes.recommendedDepartment = recommendedDept.name;

        return close(event, 'Fulfilled', message, {}, sessionAttributes);
    } else {
        const message = `I couldn't pinpoint a specific specialty for those symptoms. I suggest booking a General Medicine consultation for an initial checkup. Would you like to book one?`;
        return close(event, 'Fulfilled', message);
    }
}

/**
 * Handle Hospital Recommendations
 */
function handleHospitalRecommendation(slots, event) {
    const list = HOSPITALS.map((h, i) => `${i+1}. ${h.name} (${h.address}, Rating: ${h.rating}/5)`).join('\n');
    const message = `Here are the top hospital recommendations matching your criteria:\n${list}\n\nWould you like me to book a transport or schedule an appointment at one of these?`;
    
    return close(event, 'Fulfilled', message);
}

// Helpers for Lex V2 Response format

function elicitSlot(event, slotToElicit, messageText) {
    return {
        sessionState: {
            dialogAction: {
                type: 'ElicitSlot',
                slotToElicit: slotToElicit
            },
            intent: event.sessionState.intent,
            sessionAttributes: event.sessionState.sessionAttributes
        },
        messages: [
            {
                contentType: 'PlainText',
                content: messageText
            }
        ]
    };
}

function delegate(event) {
    return {
        sessionState: {
            dialogAction: {
                type: 'Delegate'
            },
            intent: event.sessionState.intent,
            sessionAttributes: event.sessionState.sessionAttributes
        }
    };
}

function close(event, fulfillmentState, messageText, responseCardAttributes = {}, sessionAttributes = {}) {
    return {
        sessionState: {
            dialogAction: {
                type: 'Close'
            },
            intent: {
                name: event.sessionState.intent.name,
                slots: event.sessionState.intent.slots,
                state: fulfillmentState
            },
            sessionAttributes: Object.assign({}, event.sessionState.sessionAttributes, sessionAttributes)
        },
        messages: [
            {
                contentType: 'PlainText',
                content: messageText
            }
        ],
        // Save metadata for custom client handling
        requestAttributes: responseCardAttributes
    };
}
