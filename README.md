# AI-Powered Hospital Appointment Chatbot (AWS Production Ready)

An interactive, AI-driven hospital scheduling chatbot built using **Amazon Lex V2 (NLU)**, **AWS Lambda**, **Amazon CloudWatch**, and **AWS IAM**, with a dual-layout web dashboard containing:
1. **🌐 Patient Portal**: A modern, clinical web interface hosting "Aura AI" - the chatbot assistant that handles symptom guidance, doctor assignments, hospital suggestions, and appointment scheduling.
2. **☁️ AWS Developer Console Simulator**: A visual replication of the AWS Management Console to inspect real-time Lex NLU states (slot elicitation, intent recognition confidence), inspect the running Lambda Node.js code, query the database, monitor live CloudWatch JSON log streams, inspect IAM policies, and review metrics charts (including a **40% manual scheduling effort reduction metric**).

This project runs out-of-the-box in **Simulation Mode** (fully offline mock backend) but includes a **Production AWS Mode** toggle where developers/recruiters can input AWS Cognito and Lex credentials to hook the frontend directly to live AWS resources.

---

## Technical Architecture

```mermaid
graph TD
    Client[Web Frontend: index.html/js] -->|AWS SDK: Cognito Credentials| Lex[Amazon Lex V2 Bot]
    Lex -->|NLU Processing & Dialog State| Lambda[AWS Lambda Fulfillment]
    Lambda -->|Log Events & Trace| CloudWatch[AWS CloudWatch Logs]
    Lambda -->|Read/Write| DB[(In-Memory or DynamoDB)]
    IAM[AWS IAM Roles] -->|Access Control| Lex
    IAM -->|Access Control| Lambda
```

- **Amazon Lex V2**: Processes patient queries using Natural Language Understanding (NLU), matches intent requests, asks for missing slots (Name, Doctor, Date, Time), and handles dialog delegation.
- **AWS Lambda (Node.js)**: Validates input parameters (ensuring dates are in the future and appointment times fall within 9:00 AM - 5:00 PM operating hours) and returns elicitation cues or saves bookings.
- **AWS IAM**: Grants secure cross-resource permissions (Lex invoking Lambda, Lambda logging to CloudWatch).
- **Amazon CloudWatch**: Gathers execution logs, traces chatbot sessions, and raises alarms in the event of failures.

---

## File Structure

```
├── lambda/
│   └── index.js              # Node.js source code for the AWS Lambda fulfillment function
├── terraform/
│   ├── main.tf               # Terraform IaC to deploy Lambda, IAM Roles, Log Groups & Alarms
│   ├── variables.tf          # Terraform configuration variables
│   └── outputs.tf            # Deployment outputs (ARNs, Names, Regions)
├── aws-lex-bot.json          # Amazon Lex V2 model definition JSON for easy console import
├── index.html                # Double-view frontend (Patient Portal + AWS Console Simulator)
├── index.css                 # Premium styling styles (clinical portal + dark-theme AWS console)
├── index.js                  # Frontend controller (AWS SDK interface, NLU simulator, Chart.js metrics)
└── README.md                 # Project documentation
```

---

## AWS Deployment Guide

To deploy this project to your actual AWS environment, follow these steps:

### Step 1: Deploy Backend Infrastructure using Terraform
Ensure you have the AWS CLI configured and Terraform installed.

1. Navigate to the terraform folder:
   ```bash
   cd terraform
   ```
2. Initialize Terraform and download the provider plugins:
   ```bash
   terraform init
   ```
3. Preview the plan to see what resources will be created:
   ```bash
   terraform plan
   ```
4. Deploy the infrastructure:
   ```bash
   terraform apply -auto-approve
   ```
*This will package `lambda/index.js` into a zip file, create the Lambda function, provision an IAM Role for execution, and spin up a CloudWatch Log Group and Alarm.* Note the outputs (Lambda ARN and Lex Role ARN) printed to the console.

### Step 2: Import and Setup Amazon Lex V2 Bot
1. Open the **Amazon Lex V2 Console**.
2. Click **Action** -> **Import Bot**.
3. Point to the `aws-lex-bot.json` schema file (you can zip it or upload as JSON depending on Console settings) and complete the import wizard.
4. Open the imported bot, select **Aliases** -> click your active alias (e.g. `TestBotAlias`), and hook it to the deployed Lambda function (`hospital-chatbot-fulfillment`).
5. Build and publish your bot. Copy your **Bot ID** and **Bot Alias ID** from the Lex Console.

### Step 3: Create Cognito Identity Pool for Frontend Access
To let the web browser speak with Lex V2 without exposing private access keys:
1. Open the **Amazon Cognito Console** and click **Identity Pools** -> **Create Identity Pool**.
2. Enable access for **Unauthenticated identities** (guest access).
3. Under the generated IAM policy for unauthenticated users, ensure the following permission is added:
   ```json
   {
       "Effect": "Allow",
       "Action": [
           "lex:RecognizeText"
       ],
       "Resource": "arn:aws:lex:REGION:ACCOUNT_ID:bot/BOT_ID/alias/ALIAS_ID"
   }
   ```
4. Save the pool and copy the **Identity Pool ID** (e.g., `us-east-1:xxxx-xxxx-xxxx`).

### Step 4: Run and Connect the Frontend
1. Open `index.html` in any web browser.
2. Switch to the **AWS Console** tab using the left sidebar.
3. Click the **AWS Credentials & Settings** button at the top right.
4. Input your **AWS Region**, **Cognito Identity Pool ID**, **Lex Bot ID**, and **Bot Alias ID**.
5. Click **Connect AWS Bot**.
6. Switch back to the **Patient Portal**, open the chatbot widget, and type "book an appointment". All traffic is now routed through your live AWS Lex Bot and Lambda function!

---

## Verification & Testing Scenarios

1. **Successful Appointment Flow**:
   - Message: *"I want to book an appointment"*
   - Bot asks for: Patient Name, Department, Preferred Doctor, Date, Time.
   - Enter invalid time: *"6 PM"* -> Verify validation error: *"Our clinic operating hours are between 9 AM and 5 PM..."*
   - Enter valid time: *"2 PM"* -> Booking completes with an `APT-XXXXXX` ID. Check the DynamoDB panel to see the record saved!
2. **Symptom Diagnostics Flow**:
   - Message: *"I have acute chest pain and shortness of breath"*
   - Verify the bot recommends the **Cardiology** department, lists Cardiology doctors, and invites you to schedule a consultation.
3. **AWS Console Real-Time Tracking**:
   - Keep the AWS Console tab open side-by-side or switch to it while chat is active.
   - Verify the **Amazon Lex** sub-view displays current slot states (e.g., `PatientName: Filled`, `Department: Eliciting`).
   - Check the **CloudWatch Logs** pane to inspect the live JSON payload structures of Lex requests, Lambda invokes, and database validations.
