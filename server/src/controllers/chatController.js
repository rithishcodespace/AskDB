/**
 * Chat Controller
 * Handles POST /api/chat/query
 * Simply receives the request and returns the response without login or business logic.
 */

const queryChat = async (req, res, next) => {
  try {
    const { prompt = "", connectionId = null } = req.body || {};

    // Standard response format for query execution
    return res.status(200).json({
      success: true,
      data: {
        id: Date.now().toString(),
        prompt: String(prompt || "").trim() || "Sample query",
        connectionId: connectionId || null,
        sql: `SELECT department, AVG(salary) AS average_salary, COUNT(*) AS headcount, location\nFROM employees\nGROUP BY department, location\nORDER BY average_salary DESC;`,
        executionTimeMs: 14,
        columns: ["Department", "Average Salary", "Headcount", "Location"],
        rows: [
          ["Engineering", "$128,450", "52", "San Francisco, CA"],
          ["Product & Design", "$118,200", "24", "New York, NY"],
          ["Sales & Growth", "$105,760", "38", "Austin, TX"],
          ["Marketing", "$94,200", "19", "Chicago, IL"],
          ["Finance & Ops", "$91,500", "15", "Boston, MA"],
          ["Customer Success", "$78,400", "28", "Remote"],
          ["Human Resources", "$76,800", "12", "Seattle, WA"],
          ["Legal & Compliance", "$135,000", "6", "Washington, DC"]
        ]
      }
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  queryChat
};
