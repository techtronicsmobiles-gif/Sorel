// Demo pickup coverage. Match district, city and exact PIN at booking time.
// India Post office directory (look up each PIN):
// https://www.indiapost.gov.in/post-office-details?pincode=641601
// Tamil Nadu circle office PINs: https://www.indiapost.gov.in/VAS/Pages/News/ListofPO.pdf
export const serviceAreas = [
  { district: 'Chennai', city: 'Chennai', pincodes: ['600001', '600002', '600004', '600017'] },
  { district: 'Coimbatore', city: 'Coimbatore', pincodes: ['641001', '641002'] },
  { district: 'Madurai', city: 'Madurai', pincodes: ['625001', '625016'] },
  { district: 'Tiruchirappalli', city: 'Tiruchirappalli', pincodes: ['620001'] },
  { district: 'Salem', city: 'Salem', pincodes: ['636001'] },
  { district: 'Tiruppur', city: 'Tiruppur', pincodes: ['641601'] },
]
