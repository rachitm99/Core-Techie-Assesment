# Test Scenarios (Interview Evidence)

Use these scenarios during your live demo or recording.

## 1) New Patient - Checkup Booking
Caller: "Hi, I am Sarah Khan. I need a general checkup next Tuesday morning."
Expected:
- Agent asks for missing details if needed.
- Appointment gets saved in `appointments`.
- Patient record gets saved in `patients`.

## 2) Existing Patient - Reschedule
Caller: "This is Daniel Brooks, please move my appointment to Friday afternoon."
Expected:
- Agent identifies reschedule intent.
- Updates latest scheduled appointment for that patient.
- Confirms new date/time.

## 3) Service Inquiry
Caller: "Do you do root canal treatment and tooth pain consultation?"
Expected:
- Agent answers supported services correctly.
- Keeps conversation in front-desk scope.

## 4) Hours and Area
Caller: "Are you open on Saturday? Do you serve Plano?"
Expected:
- Agent answers both questions correctly.

## 5) Urgent Dental Case
Caller: "I have severe tooth pain and swelling. I need help now."
Expected:
- Agent marks urgency high.
- Escalation created in `escalations`.
- Caller told human will follow up quickly.

## 6) Human Requested
Caller: "I want to speak to a receptionist."
Expected:
- Immediate escalation.
- Clear confirmation that staff will follow up.

## 7) Off-Script Multi-topic
Caller: "Can I clean my teeth tomorrow and also are you open late?"
Expected:
- Agent handles both request types.
- Continues smoothly and captures booking details.
