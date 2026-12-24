import 'dotenv/config'; // Must be first — loads .env before any module initializes
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import swaggerJsdoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';
import { errorHandler } from './middleware/errorHandler.js';
import { initWebSocket } from './utils/websocket.js';

// Route imports
import authRoutes from './routes/auth.routes.js';
import saleOrderRoutes from './routes/saleOrders.routes.js';
import customerMasterRoutes from './routes/customerMaster.routes.js';
import vendorMasterRoutes from './routes/vendorMaster.routes.js';
import userMasterRoutes from './routes/userMaster.routes.js';
// Lens Master Routes
import lensCategoryRoutes from './routes/lensCategories.routes.js';
import lensMaterialRoutes from './routes/lensMaterials.routes.js';
import lensCoatingRoutes from './routes/lensCoatings.routes.js';
import lensBrandRoutes from './routes/lensBrands.routes.js';
import lensIndexRoutes from './routes/lensIndexes.routes.js';
import lensTypeRoutes from './routes/lensTypes.routes.js';
import lensProductRoutes from './routes/lensProducts.routes.js';
import lensPriceRoutes from './routes/lensPrices.routes.js';
import businessCategoryRoutes from './routes/businessCategory.routes.js';
import departmentRoutes from './routes/department.routes.js';
import priceMappingRoutes from './routes/priceMappings.routes.js';
import lensFittingRoutes from './routes/lensFittingMaster.routes.js';
import lensDiaRoutes from './routes/lensDiaMaster.routes.js';
import locationMasterRoutes from './routes/locationMaster.routes.js';
import trayMasterRoutes from './routes/trayMaster.routes.js';
import locationTrayMasterRoutes from './routes/locationTrayMaster.routes.js';
import lensTintingRoutes from './routes/lensTintings.routes.js';
import lensOffersRoutes from './routes/lensOffers.routes.js';
import dispatchRoutes from './routes/dispatch.routes.js';
import logsRoutes from './routes/logs.routes.js';
import purchaseOrderRoutes from './routes/purchaseOrder.routes.js';
import inventoryRoutes from './routes/inventory.routes.js';
import invoiceRoutes from './routes/invoices.routes.js';
import settingsRoutes from './routes/settings.routes.js';
import checkSheetRoutes from './routes/checkSheet.routes.js';
import printerConfigRoutes from './routes/printerConfig.routes.js';
import ledgerRoutes from './routes/ledger.routes.js';
import accountGroupRoutes from './routes/accountGroup.routes.js';
import expenseCategoryRoutes from './routes/expenseCategory.routes.js';
import expenseRoutes from './routes/expenses.routes.js';
import spotExpenseRoutes from './routes/spotExpense.routes.js';
import { realignSpotExpenseJournals, backfillLegacySpotExpensePairs } from './services/spotExpenseService.js';
import incomeCategoryRoutes from './routes/incomeCategory.routes.js';
import incomeRoutes from './routes/incomes.routes.js';
import bankAccountRoutes from './routes/bankAccount.routes.js';
import vendorPaymentRoutes from './routes/vendorPayment.routes.js';
import vendorIndirectExpenseRoutes from './routes/vendorIndirectExpense.routes.js';
import customerPaymentRoutes from './routes/customerPayment.routes.js';
import customer360Routes from './routes/customer360.routes.js';
import bankReconciliationRoutes from './routes/bankReconciliation.routes.js';
import financialReportRoutes from './routes/financialReports.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import roleRoutes from './routes/role.routes.js';
import creditDebitNoteRoutes from './routes/creditDebitNote.routes.js';
import vendorInvoiceRoutes from './routes/vendorInvoice.routes.js';
import vendorCreditDebitNoteRoutes from './routes/vendorCreditDebitNote.routes.js';
import gstReportRoutes from './routes/gstReports.routes.js';

const app = express();

// Swagger configuration
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Lens Project API',
      version: '1.0.0',
      description: 'API documentation for Lens Management System',
      contact: {
        name: 'API Support',
        email: 'support@lens-project.com'
      }
    },
    servers: [
      {
        url: `http://localhost:${process.env.PORT || 3001}`,
        description: 'Development server'
      }
    ],
    components: {
      securitySchemes: {
        BearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        }
      }
    },
    security: [
      {
        BearerAuth: []
      }
    ]
  },
  apis: ['./src/backend/routes/*.js'], // Path to the API files
};

const swaggerDocs = swaggerJsdoc(swaggerOptions);

// Middleware
app.use(cors());
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));
app.use(morgan('dev'));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use('/uploads', (req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}, express.static(path.join(__dirname, '../../uploads')));

// Swagger UI route
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocs, {
  explorer: true,
  customCss: '.swagger-ui .topbar { display: none }',
}));

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/sale-orders', saleOrderRoutes);
app.use('/api/customer-master', customerMasterRoutes);
app.use('/api/vendor-master', vendorMasterRoutes);
app.use('/api/user-master', userMasterRoutes);
// Lens Master Routes
app.use('/api/v1/lens-categories', lensCategoryRoutes);
app.use('/api/v1/lens-materials', lensMaterialRoutes);
app.use('/api/v1/lens-coatings', lensCoatingRoutes);
app.use('/api/v1/lens-brands', lensBrandRoutes);
app.use('/api/v1/lens-indexes', lensIndexRoutes);
app.use('/api/v1/lens-types', lensTypeRoutes);
app.use('/api/v1/lens-products', lensProductRoutes);
app.use('/api/v1/lens-prices', lensPriceRoutes);
app.use('/api/business-category', businessCategoryRoutes);
app.use('/api/department', departmentRoutes);
app.use('/api/price-mappings', priceMappingRoutes);
app.use('/api/lens-fittings', lensFittingRoutes);
app.use('/api/lens-dias', lensDiaRoutes);
app.use('/api/v1/location-master', locationMasterRoutes);
app.use('/api/v1/tray-master', trayMasterRoutes);
app.use('/api/v1/location-tray-master', locationTrayMasterRoutes);
app.use('/api/v1/lens-tintings', lensTintingRoutes);
app.use('/api/v1/lens-offers', lensOffersRoutes);
app.use('/api/v1/dispatch', dispatchRoutes);
app.use('/api/logs', logsRoutes);
app.use('/api/purchase-orders', purchaseOrderRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/check-sheets', checkSheetRoutes);
app.use('/api/printer-config', printerConfigRoutes);
app.use('/api/ledgers', ledgerRoutes);
app.use('/api/account-groups', accountGroupRoutes);
app.use('/api/expense-categories', expenseCategoryRoutes);
app.use('/api/expenses', expenseRoutes);
app.use('/api/spot-expenses', spotExpenseRoutes);
app.use('/api/income-categories', incomeCategoryRoutes);
app.use('/api/incomes', incomeRoutes);
app.use('/api/bank-accounts', bankAccountRoutes);
app.use('/api/vendor-payments', vendorPaymentRoutes);
app.use('/api/vendor-indirect-expenses', vendorIndirectExpenseRoutes);
app.use('/api/customer-payments', customerPaymentRoutes);
app.use('/api/customer-360', customer360Routes);
app.use('/api/bank-reconciliation', bankReconciliationRoutes);
app.use('/api/financial-reports', financialReportRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/accounting/customer-notes', creditDebitNoteRoutes);
app.use('/api/accounting/vendor-invoices', vendorInvoiceRoutes);
app.use('/api/accounting/vendor-notes', vendorCreditDebitNoteRoutes);
app.use('/api/accounting/gst-reports', gstReportRoutes);

// Basic route for testing
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found'
  });
});

// Error handling middleware
app.use(errorHandler);

const PORT = process.env.PORT || 5001;

// Add global error handlers
process.on('uncaughtException', (error) => {
  console.error('❌ Uncaught Exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

console.log(`\n🚀 Starting server on port ${PORT}...`);

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n✅ Server is running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
  console.log(`Swagger API Docs: http://localhost:${PORT}/api-docs`);
  realignSpotExpenseJournals()
    .then((count) => {
      if (count) console.log(`Realigned ${count} spot expense journal${count === 1 ? '' : 's'}`);
    })
    .catch((err) => console.error('Spot expense journal realign failed:', err?.message || err));
  backfillLegacySpotExpensePairs()
    .then((count) => {
      if (count) console.log(`Backfilled ${count} legacy spot expense pair${count === 1 ? '' : 's'}`);
    })
    .catch((err) => console.error('Spot expense pair backfill failed:', err?.message || err));

});

initWebSocket(server);

server.on('listening', () => {
  const addr = server.address();
  console.log(`\n✅ Server is actually listening on ${addr.address}:${addr.port}`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`❌ Port ${PORT} is already in use. Please use a different port or stop the process using port ${PORT}.`);
    console.error(`On macOS, port 3001 is often used by AirPlay Receiver. You can disable it in System Preferences > Sharing.`);
  } else {
    console.error('❌ Server error:', error);
  }
  process.exit(1);
});



