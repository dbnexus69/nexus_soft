const commissionsService = require('../services/commissions.service');
const { success, noContent } = require('../utils/apiResponse');

exports.listAgents = async (req, res, next) => {
  try {
    const result = await commissionsService.listAgents({
      pagination: req.pagination,
      search: req.query.search,
      status: req.query.status,
      // `?ready=true`: solo los que ya llegaron a su mínimo para retirar («Por pagar»).
      ready: req.query.ready === 'true'
    });
    success(res, result.data, result.meta);
  } catch (err) {
    next(err);
  }
};

exports.createAgent = async (req, res, next) => {
  try {
    const { aviso, ...data } = await commissionsService.createAgent(req.validatedBody);
    success(res, data, aviso ? { aviso } : null, 201);
  } catch (err) {
    next(err);
  }
};

exports.updateAgent = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    const result = await commissionsService.updateAgent(id, req.validatedBody);
    success(res, result);
  } catch (err) {
    next(err);
  }
};

exports.deleteAgent = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    await commissionsService.deleteAgent(id);
    noContent(res);
  } catch (err) {
    next(err);
  }
};

exports.listSettlements = async (req, res, next) => {
  try {
    const result = await commissionsService.listSettlements({
      pagination: req.pagination,
      agentId: req.query.agentId,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo
    });
    success(res, result.data, result.meta);
  } catch (err) {
    next(err);
  }
};

exports.createSettlement = async (req, res, next) => {
  try {
    const result = await commissionsService.createSettlement(req.body);
    success(res, result, null, 201);
  } catch (err) {
    next(err);
  }
};
