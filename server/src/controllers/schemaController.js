const createError = require("http-errors");

const fetchSchema = async (req, res, next) => {
  try {
    const rawUserId =
      req.user?.id ||
      req.headers["x-user-id"] ||
      req.query?.userId ||
      req.query?.user_id ||
      req.body?.userId ||
      req.body?.user_id;

    const userId = rawUserId ? parseInt(rawUserId, 10) : null;

    const connectionId =
      req.body?.connectionId ||
      req.body?.connection_id ||
      req.query?.connectionId ||
      req.query?.connection_id ||
      null;

    const database =
      req.body?.database ||
      req.body?.database_name ||
      req.body?.dbName ||
      req.query?.database ||
      req.query?.database_name ||
      req.query?.dbName ||
      null;

    const type = req.body?.type || req.query?.type || null;

    // Consolidate received payload
    const receivedPayload = {
      userId,
      connectionId,
      database,
      type,
      ...req.query,
      ...req.body
    };

    return res.status(200).json({
      success: true,
      message: "Schema request received successfully",
      data: {
        userId,
        connectionId,
        database,
        type,
        tables: []
      },
      receivedPayload
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  fetchSchema
};

