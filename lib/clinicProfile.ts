export interface ClinicProfile {
  businessName: string;
  timezone: string;
  hours: Record<string, string>;
  openDays: number[];
  openHour24: number;
  closeHour24: number;
  emergencyAppointments: boolean;
  serviceAreas: string[];
  services: string[];
}

export const clinicProfile: ClinicProfile = {
  businessName: "Bright Smile Dental Clinic",
  timezone: "America/Chicago",
  hours: {
    monday: "9:00 AM - 7:00 PM",
    tuesday: "9:00 AM - 7:00 PM",
    wednesday: "9:00 AM - 7:00 PM",
    thursday: "9:00 AM - 7:00 PM",
    friday: "9:00 AM - 7:00 PM",
    saturday: "9:00 AM - 7:00 PM",
    sunday: "Closed"
  },
  openDays: [1, 2, 3, 4, 5, 6],
  openHour24: 9,
  closeHour24: 19,
  emergencyAppointments: true,
  serviceAreas: ["Dallas", "Irving", "Plano", "Richardson"],
  services: [
    "General checkups",
    "Teeth cleaning",
    "Tooth pain consultation",
    "Cavity treatment",
    "Root canal consultation",
    "Crowns",
    "Dental emergencies",
    "Appointment rescheduling"
  ]
};