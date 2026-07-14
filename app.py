"""
AI Interview Trainer - Flask Backend
=====================================
This application integrates with an IBM Watsonx Orchestrate AI agent
to generate interview questions, model answers, and preparation tips
based on user-provided job role, experience level, and technical skills.
"""

from dotenv import load_dotenv

from flask import Flask, render_template, request, jsonify
import os
import time
import requests
import json


load_dotenv()

WATSONX_API_KEY = os.getenv("WATSONX_API_KEY")
WATSONX_AGENT_ID = os.getenv("WATSONX_AGENT_ID")
WATSONX_ORCHESTRATE_URL = os.getenv("WATSONX_ORCHESTRATE_URL") 

def get_access_token():
    response = requests.post(
        "https://iam.cloud.ibm.com/identity/token",
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json"
        },
        data={
            "grant_type": "urn:ibm:params:oauth:grant-type:apikey",
            "apikey": WATSONX_API_KEY
        }
    )

    response.raise_for_status()

    return response.json()["access_token"]
    
       
# ---------------------------------------------------------------------------
# App Initialization
# ---------------------------------------------------------------------------
app = Flask(__name__)


# ---------------------------------------------------------------------------
# Helper: Build the prompt sent to the Watsonx Orchestrate agent
# ---------------------------------------------------------------------------
def build_prompt(job_role: str, experience_level: str, technical_skills: str) -> str:
    """
    Constructs a structured prompt for the Watsonx Orchestrate agent.
    The prompt requests six distinct sections separated by clear headers
    so the frontend can parse and display them in individual cards.
    """
    return f"""
You are an expert interview coach. Generate a comprehensive interview preparation 
package for the following candidate profile:

Job Role: {job_role}
Experience Level: {experience_level}
Technical Skills: {technical_skills}

Please provide the following six sections exactly as labelled:

## HR Interview Questions
List 5 common HR/behavioral interview questions relevant to this role and experience level.

## Technical Interview Questions
List 5 technical interview questions specifically tailored to the skills and role mentioned.

## Model Answers
Provide concise model answers for 3 of the above questions (mix of HR and technical).

## Interview Preparation Tips
List 5 actionable tips to help the candidate prepare effectively for this interview.

## Common Mistakes to Avoid
List 5 common mistakes candidates make and how to avoid them.

## Revision Checklist
Provide a checklist of 6 key topics or skills the candidate should revise before the interview.
""".strip()


# ---------------------------------------------------------------------------
# Helper: Call the IBM Watsonx Orchestrate agent API (async run + poll)
# ---------------------------------------------------------------------------
def call_watsonx_orchestrate(prompt: str) -> dict:
    """
    Posts a new run to the Watsonx Orchestrate agent, then polls
    GET /v1/orchestrate/runs/{run_id}/messages until the assistant
    message arrives.  Returns the full messages list.
    """
    access_token = get_access_token()

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json"
    }

    # ── 1. Submit the run ────────────────────────────────────────────────────
    payload = {
        "message": {
            "role": "user",
            "content": prompt
        },
        "agent_id": WATSONX_AGENT_ID
    }

    run_resp = requests.post(
        f"{WATSONX_ORCHESTRATE_URL}/v1/orchestrate/runs",
        headers=headers,
        json=payload,
        timeout=60,
    )
    run_resp.raise_for_status()
    run_data = run_resp.json()

    run_id    = run_data.get("run_id")
    thread_id = run_data.get("thread_id")
    if not run_id:
        raise ValueError(f"No run_id in response: {run_data}")

    # ── 2. Poll run status until completed/failed ────────────────────────────
    # Endpoint: GET /v1/orchestrate/runs/{run_id}
    run_status_url    = f"{WATSONX_ORCHESTRATE_URL}/v1/orchestrate/runs/{run_id}"
    # Fallback: thread messages endpoint (used if run body lacks output text)
    thread_msgs_url   = f"{WATSONX_ORCHESTRATE_URL}/v1/orchestrate/threads/{thread_id}/messages" if thread_id else None

    max_attempts  = 60   # 60 × 3 s = 3 min ceiling
    poll_interval = 3    # seconds between polls

    for attempt in range(max_attempts):
        time.sleep(poll_interval)

        status_resp = requests.get(run_status_url, headers=headers, timeout=30)
        status_resp.raise_for_status()
        run_status = status_resp.json()

        status = run_status.get("status", "")

        if status in ("failed", "error", "cancelled"):
            raise RuntimeError(f"Watsonx run {run_id} ended with status: {status}")

        if status in ("completed", "success", "done"):
            # Try to get the output text directly from the run object
            output = run_status.get("output") or run_status.get("response")
            if output:
                return run_status  # extract_text_from_response handles this

            # If run object has no text, fetch thread messages
            if thread_msgs_url:
                msgs_resp = requests.get(thread_msgs_url, headers=headers, timeout=30)
                msgs_resp.raise_for_status()
                messages = msgs_resp.json()

                msg_list = messages if isinstance(messages, list) else messages.get("messages", [])

                # Return the last assistant/agent message
                for msg in reversed(msg_list):
                    role = msg.get("role") or msg.get("author") or msg.get("type") or ""
                    if role in ("assistant", "agent"):
                        return msg

            # Nothing found — return the run dict so the fallback JSON dump logs it
            return run_status

    raise TimeoutError(f"Watsonx run {run_id} did not complete within {max_attempts * poll_interval}s")


# ---------------------------------------------------------------------------
# Helper: Extract plain text from the Watsonx Orchestrate response envelope
# ---------------------------------------------------------------------------
def extract_text_from_response(result: dict) -> str:
    """
    Extracts the plain-text content from a Watsonx Orchestrate response dict.
    Handles all known shapes (run status object or message object):

      • {"output": {"text": "..."}}                           — run with output.text
      • {"output": [{"text": "..."}]}                        — run with output list
      • {"content": "text here"}                             — message content string
      • {"content": [{"type": "text", "text": "..."}]}       — message content array
      • {"text": "text here"}                                — direct text key
    """
    # Shape 1: run status object — output.text or output[0].text
    output = result.get("output")
    if isinstance(output, dict) and "text" in output:
        return output["text"]
    if isinstance(output, list):
        for item in output:
            if isinstance(item, dict) and "text" in item:
                return item["text"]

    # Shape 2: message content as a plain string
    content = result.get("content")
    if isinstance(content, str) and content.strip():
        return content

    # Shape 3: message content as a list of typed parts
    if isinstance(content, list):
        # Try matching on type=="text" first, then fall back to any item with a "text" key
        parts = [p.get("text", "") for p in content
                 if isinstance(p, dict) and p.get("type") == "text" and p.get("text")]
        if not parts:
            parts = [p.get("text", "") for p in content
                     if isinstance(p, dict) and p.get("text")]
        if parts:
            return "\n".join(parts)

    # Shape 4: direct "text" key (Watsonx Orchestrate message object)
    text = result.get("text")
    if isinstance(text, str) and text.strip():
        return text

    # Fallback: dump so the AGENT RAW TEXT log shows exactly what arrived
    return json.dumps(result, indent=2)


# ---------------------------------------------------------------------------
# Helper: Parse the agent's raw text into individual section strings
# ---------------------------------------------------------------------------
def parse_agent_response(raw_text: str) -> dict:
    """
    Parses the agent's markdown-formatted response into a dictionary
    keyed by section name so the frontend can render each card separately.
    """
    sections = {
        "hr_questions": "",
        "technical_questions": "",
        "model_answers": "",
        "preparation_tips": "",
        "common_mistakes": "",
        "revision_checklist": "",
    }

    # Map markdown headers to dictionary keys
    header_map = {
        "HR Interview Questions": "hr_questions",
        "Technical Interview Questions": "technical_questions",
        "Model Answers": "model_answers",
        "Interview Preparation Tips": "preparation_tips",
        "Common Mistakes to Avoid": "common_mistakes",
        "Revision Checklist": "revision_checklist",
    }

    current_key = None
    buffer = []

    for line in raw_text.splitlines():
        stripped = line.strip()
        matched = False
        for header, key in header_map.items():
            if stripped.startswith("##") and header in stripped:
                if current_key and buffer:
                    sections[current_key] = "\n".join(buffer).strip()
                current_key = key
                buffer = []
                matched = True
                break
        if not matched and current_key is not None:
            buffer.append(line)

    # Flush the last section
    if current_key and buffer:
        sections[current_key] = "\n".join(buffer).strip()

    return sections


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.route("/")
def index():
    """Render the main single-page application."""
    return render_template("index.html")


@app.route("/generate", methods=["POST"])
def generate():
    """
    API endpoint that accepts candidate details and returns AI-generated
    interview preparation content from the IBM Watsonx Orchestrate agent.

    Expected JSON body:
        {
            "job_role": "Software Engineer",
            "experience_level": "Mid-Level",
            "technical_skills": "Python, Django, REST APIs"
        }
    """
    data = request.get_json()

    # --- Input validation ---
    job_role = (data.get("job_role") or "").strip()
    experience_level = (data.get("experience_level") or "").strip()
    technical_skills = (data.get("technical_skills") or "").strip()

    if not job_role or not experience_level or not technical_skills:
        return jsonify({"error": "All fields (job_role, experience_level, technical_skills) are required."}), 400

    try:
        prompt = build_prompt(job_role, experience_level, technical_skills)
        raw_result = call_watsonx_orchestrate(prompt)
        raw_text = extract_text_from_response(raw_result)
        parsed = parse_agent_response(raw_text)
        return jsonify({"success": True, "data": parsed})

    except NotImplementedError as nie:
        # Expected during development — Watsonx not yet configured
        return jsonify({"error": str(nie)}), 503

    except requests.exceptions.RequestException as req_err:
        return jsonify({"error": f"Failed to reach Watsonx Orchestrate: {str(req_err)}"}), 502

    except Exception as exc:
        return jsonify({"error": f"An unexpected error occurred: {str(exc)}"}), 500


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    # Set debug=False in production
    app.run(debug=False, host="0.0.0.0", port=5000)
