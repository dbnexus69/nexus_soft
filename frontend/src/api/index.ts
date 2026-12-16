export { login, logout, getMe } from './auth';
export type { LoginResponse } from './auth';
export {
  listUsers, getUser, createUser, updateUser, deleteUser,
  updateRolePermissions, getRolePermissions, getMyPermissions, getRolesSchema,
} from './users';
export {
  listClients, getClient, createClient, updateClient, toggleClientStatus, suggestDestinations, getClientBalances,
} from './clients';
export {
  listResponsables, getResponsable, createResponsable, updateResponsable, setResponsableStatus,
} from './responsables';
export {
  listSales, getSale, getCreditPortfolio, getClientCredits, getSaleProducts, getSaleProductsByCategory, createSale, updateSale, voidSale,
  registerPayment, getSalePayments, getSalePaymentLines, getSaleBalances, getSaleLoans, getReceivedLoans,
  uploadProductVoucher, listProductVouchers, getProductVoucherUrl, deleteProductVoucher,
  sendVoucher, getVoucherUrl, updateReviewStatus,
  getLineForCorrection, correctLine, listCorrections,
} from './sales';
export {
  createLoan, repayLoan, revertLoan, voidReceipt, revertReceipt, revertPayment,
} from './balances';
export {
  listSaleDrafts, getSaleDraft, createSaleDraft, updateSaleDraft, deleteSaleDraft,
} from './saleDrafts';
export type { SaleDraftSummary, SaleDraft, SavedSaleDraft } from './saleDrafts';
export {
  listFlights, listCheckins, updateCheckin, cancelCheckin, listCruisesCalendar,
} from './flights';
export {
  listCommissionAgents, createCommissionAgent, updateCommissionAgent, deleteCommissionAgent,
  listSettlements, createSettlement,
} from './commissions';
export {
  listQuotes, getQuote, createQuote, updateQuote, deleteQuote, duplicateQuote,
  sendQuote, respondQuote, convertQuoteToSale, getQuotePdfUrl,
  uploadQuoteLineImage, deleteQuoteLineImage,
} from './quotes';
export type { QuoteDraft } from './quotes';
export {
  getAllConfig, getConfigSection, getConfigItem, createConfigItem, updateConfigItem, deleteConfigItem,
  listSupplierDocuments, uploadSupplierDocument, deleteSupplierDocument, getSupplierDocumentUrl,
} from './config';
export type { SupplierDocument } from './config';
export {
  getDashboard, getAttention, getCreditBreakdown, getIva, getPeriodReport,
} from './stats';
export type { PeriodReport, PeriodFigures, ReportRange } from './stats';
// Avisos de la campana (spec 058).
export { getNotifications } from './notifications';
export type { NotificationSummary, CreditNotice } from './notifications';

// Empresas: solo el superadministrador. `getBranding` la usa cualquiera.
export {
  listCompanies, getCompany, createCompany, updateCompany, uploadCompanyLogo, getBranding,
  startImpersonation, stopImpersonation,
} from './companies';
export type { Empresa, NuevaEmpresa } from './companies';
export {
  getCompanyProfile, updateCompanyProfile, uploadCompanyProfileLogo,
  uploadVoucherHeaderImage, uploadVoucherFooterImage, deleteVoucherHeaderImage, deleteVoucherFooterImage, previewVoucher,
} from './companyProfile';
export type { PerfilEmpresa, CambiosPerfil, Clausula } from './companyProfile';
