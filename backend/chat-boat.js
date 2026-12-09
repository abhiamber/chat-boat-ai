require('dotenv').config();
const Groq = require("groq-sdk")
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const NodeCache = require("node-cache");
const myCache = new NodeCache({ stdTTL: 60 * 60 * 24 });
const { vectorStorefunc } = require("./prepare")

const { tavily } = require("@tavily/core");
const { systemPrompt, toolCallingDescription } = require('./src/systemPrompt');
const { modelName } = require('./src/config');
const { webSearchWithTavily } = require('./src/tool/webSearchTool');

const tvly = tavily({ apiKey: process.env.TAVILY_API_KEY });



let baseMessage = [
    {
        role: "system",
        content: systemPrompt,
    },
];




async function generate({ question, threadId, isResouceButtonClicked }) {
    let context = "";

    if (isResouceButtonClicked) {
        const store = await vectorStorefunc();

        const relevantChunk = await store.similaritySearch(question, 3);

        context = relevantChunk.map(chunk => chunk.pageContent) .join("\n\n");
    }

    const messages = myCache.get(threadId) ? [...myCache.get(threadId)]: baseMessage;

    const userContent = isResouceButtonClicked
           ? `Document context: ${context} User question: ${question} Answer using the provided document context.`
           : question;

          messages.push({
          role: "user",
          content: userContent,
         });


    let toolAttempts = 0;
    const maxToolAttempts = 5;
    while (toolAttempts < maxToolAttempts) {
        toolAttempts++

        try {
            const completion = await groq.chat.completions
                .create({
                    temperature: 0,
                    model: modelName,
                    messages: messages,
                    "tools": [
                        {
                            "type": "function",
                            "function": {
                                "name": "webSearchWithTavily",
                                "description": toolCallingDescription,

                                "parameters": {
                                    "type": "object",
                                    "properties": {
                                        "query": {
                                            "type": "string",
                                            "description": "Search query to perform search on"
                                        },
                                    },
                                    "required": ["query"]
                                }
                            }
                        }
                    ],
                    "tool_choice": "auto"
                })

            const tool_calls = completion.choices[0]?.message.tool_calls
            if (!tool_calls) {
                myCache.set(threadId, messages)
                return `Assitant: ${completion.choices[0]?.message?.content || {}}`

            }

            messages.push(completion.choices[0]?.message ?? {})

            for (let tool of tool_calls) {
                if (tool?.function?.name == 'webSearchWithTavily') {
                    let data = await webSearchWithTavily(JSON.parse(tool?.function?.arguments, null, 2))
                    messages.push({
                        tool_call_id: tool.id,
                        role: 'tool',
                        name: tool.function.name,
                        content: data
                    })
                }
            }

        } catch (error) {
            console.log(error)
        }
    }

    return `Assistant: ${messages[messages.length - 1]?.content || "I wasn't able to get enough info."}`;

}


module.exports = { generate }